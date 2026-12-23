//! 전체 Vault 백업(zip)·백업에서 풀기·휴지통 비우기.
//!
//! Vault 위치는 화면이 넘기지 않고 [`crate::ai::AiState`] 가 들고 있는 열린 Vault 를 쓴다 —
//! 웹뷰가 임의 폴더를 지우거나 묶게 하지 않기 위해서다.
//!
//! 백업은 파일을 하나씩 흘려 넣는다(큰 PDF 도 메모리에 다 올리지 않는다). 이미 압축된
//! 형식(PDF·이미지)은 그대로 담고 나머지만 deflate 한다 — 다시 압축해 봐야 시간만 든다.

use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime, ZipArchive, ZipWriter};

use crate::ai::AiState;

const PROGRESS_EVENT: &str = "vault-backup-progress";
const CHUNK: usize = 1 << 20;
/// 이 확장자는 이미 압축돼 있어 그대로 담는다.
const STORED_EXTENSIONS: &[&str] = &[
    "pdf", "png", "jpg", "jpeg", "gif", "webp", "avif", "zip", "gz", "7z", "rar", "mp4", "mp3", "woff2", "docx", "xlsx", "pptx",
];

/// 실행 중인 백업·복원 하나를 멈출 수 있게 한다.
#[derive(Default)]
pub struct BackupState {
    cancel: Arc<AtomicBool>,
    running: AtomicBool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupEstimate {
    pub files: u64,
    pub bytes: u64,
    /// 다시 만들 수 있어 뺄 수 있는 검색 색인·캐시 크기
    pub rebuildable_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    pub path: String,
    pub files: u64,
    pub bytes: u64,
    pub archive_bytes: u64,
    pub millis: u64,
    /// 읽지 못해(다른 프로그램이 잠근 파일 등) 백업에서 뺀 파일. 없으면 응답에 나오지 않는다
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub skipped: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    pub path: String,
    pub files: u64,
    pub bytes: u64,
    /// 이름이 겹치거나(대소문자만 다른 경우 등) 이 PC 에서 쓸 수 없는 이름이라 풀지 않은 항목. 없으면 응답에 나오지 않는다
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub skipped: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupProgress {
    /// "write" | "restore"
    pub phase: &'static str,
    pub files_done: u64,
    pub files_total: u64,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub current: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrashStats {
    /// 휴지통 목록(index.json)에 적힌 항목 수
    pub entries: u64,
    /// trash/notes 안의 메모 노트 수(index.json 에는 적히지 않는다)
    pub notes: u64,
    /// 휴지통 폴더 안 실제 파일 수(index.json 제외)
    pub files: u64,
    pub bytes: u64,
}

struct SourceFile {
    absolute: PathBuf,
    /// Vault 기준 `/` 경로
    relative: String,
    size: u64,
    modified: Option<SystemTime>,
    /// 비어 있는 폴더(항목만 만든다). 파일 수·크기에는 세지 않는다
    is_dir: bool,
}

fn vault_root(ai: &AiState) -> Result<PathBuf, String> {
    ai.root().ok_or_else(|| tr!("열린 Vault 가 없습니다.", "No vault is open."))
}

/// 다시 만들 수 있는 파일 — 검색 색인 DB 와 렌더 캐시. `index/` 아래 다른 파일(설정 등)은 지키는 값이라 남긴다.
fn is_rebuildable(relative: &str) -> bool {
    let lower = relative.to_ascii_lowercase();
    if lower.starts_with(".iwae/cache/") {
        return true;
    }
    if let Some(rest) = lower.strip_prefix(".iwae/index/") {
        return !rest.contains('/') && (rest.ends_with(".sqlite") || rest.ends_with(".sqlite-wal") || rest.ends_with(".sqlite-shm") || rest.ends_with(".sqlite-journal"));
    }
    false
}

fn same_path(left: &Path, right: &Path) -> bool {
    let normalize = |path: &Path| path.to_string_lossy().replace('\\', "/").trim_end_matches('/').to_lowercase();
    normalize(left) == normalize(right)
}

/// Vault 안의 파일을 모두 모은다. 링크는 따라가지 않고, `skip` 경로(만드는 중인 zip)는 뺀다.
fn collect(root: &Path, include_rebuildable: bool, skip: &[PathBuf]) -> io::Result<(Vec<SourceFile>, u64)> {
    let mut files = Vec::new();
    let mut rebuildable = 0u64;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        // 하위 폴더 하나를 못 읽는다고 백업 전체를 멈추지 않는다(Vault 맨 위 폴더만 실패로 본다)
        let mut entries: Vec<_> = match fs::read_dir(&dir) {
            Ok(entries) => entries.filter_map(Result::ok).collect(),
            Err(err) if dir == root => return Err(err),
            Err(_) => continue,
        };
        entries.sort_by_key(|entry| entry.file_name());
        for entry in entries {
            let path = entry.path();
            let meta = match fs::symlink_metadata(&path) {
                Ok(meta) => meta,
                Err(_) => continue,
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                // 비어 있는 폴더는 항목으로 남겨야 복원해도 그대로다(다시 만들 수 있는 캐시 폴더는 뺀다)
                let is_empty = fs::read_dir(&path).is_ok_and(|mut inner| inner.next().is_none());
                if is_empty && !skip.iter().any(|item| same_path(item, &path)) {
                    let relative = path
                        .strip_prefix(root)
                        .map_err(|err| io::Error::other(err.to_string()))?
                        .components()
                        .map(|part| part.as_os_str().to_string_lossy().into_owned())
                        .collect::<Vec<_>>()
                        .join("/");
                    if include_rebuildable || !is_rebuildable(&format!("{relative}/")) {
                        files.push(SourceFile { absolute: path.clone(), relative, size: 0, modified: meta.modified().ok(), is_dir: true });
                    }
                }
                stack.push(path);
                continue;
            }
            if !meta.is_file() || skip.iter().any(|item| same_path(item, &path)) {
                continue;
            }
            let relative = path
                .strip_prefix(root)
                .map_err(|err| io::Error::other(err.to_string()))?
                .components()
                .map(|part| part.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            if is_rebuildable(&relative) {
                rebuildable += meta.len();
                if !include_rebuildable {
                    continue;
                }
            }
            files.push(SourceFile { absolute: path, relative, size: meta.len(), modified: meta.modified().ok(), is_dir: false });
        }
    }
    files.sort_by(|a, b| a.relative.cmp(&b.relative));
    Ok((files, rebuildable))
}

pub fn estimate(root: &Path, include_rebuildable: bool) -> Result<BackupEstimate, String> {
    let (files, rebuildable_bytes) = collect(root, include_rebuildable, &[]).map_err(|err| tr!("Vault 를 읽지 못했습니다: {err}", "Could not read the vault: {err}"))?;
    Ok(BackupEstimate { files: files.iter().filter(|file| !file.is_dir).count() as u64, bytes: files.iter().map(|file| file.size).sum(), rebuildable_bytes })
}

/// 유닉스 초 → zip(MS-DOS) 날짜. 1980 이전이나 범위 밖이면 기본값.
/// zip 시각은 시간대 없는 "현지 시각"이라, 화면이 알려 준 UTC 차이(분)를 더한다.
fn zip_time(modified: Option<SystemTime>, utc_offset_minutes: i32) -> DateTime {
    let Some(seconds) = modified.and_then(|time| time.duration_since(UNIX_EPOCH).ok()).map(|value| value.as_secs() as i64 + i64::from(utc_offset_minutes) * 60) else {
        return DateTime::default();
    };
    let days = seconds.div_euclid(86_400);
    let rest = seconds.rem_euclid(86_400);
    // Howard Hinnant 의 civil_from_days
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u8;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u8;
    let year = yoe + era * 400 + i64::from(month <= 2);
    if !(1980..=2107).contains(&year) {
        return DateTime::default();
    }
    let second = ((rest % 60) as u8) & !1;
    DateTime::from_date_and_time(year as u16, month, day, (rest / 3600) as u8, ((rest % 3600) / 60) as u8, second).unwrap_or_default()
}

fn compression_for(relative: &str) -> CompressionMethod {
    let extension = relative.rsplit_once('.').map(|(_, ext)| ext.to_ascii_lowercase()).unwrap_or_default();
    if STORED_EXTENSIONS.contains(&extension.as_str()) {
        CompressionMethod::Stored
    } else {
        CompressionMethod::Deflated
    }
}

fn part_path(dest: &Path) -> PathBuf {
    let mut name = dest.file_name().map(|value| value.to_os_string()).unwrap_or_default();
    name.push(".part");
    dest.with_file_name(name)
}

/// Vault 전체를 `dest` zip 으로 묶는다. 모든 항목은 `<Vault 폴더 이름>/` 아래에 들어간다.
/// 다 쓰기 전에는 `<dest>.part` 에 쓰고, 실패·취소하면 지운다.
pub fn create_backup(
    root: &Path,
    dest: &Path,
    include_rebuildable: bool,
    utc_offset_minutes: i32,
    cancel: &AtomicBool,
    progress: &dyn Fn(BackupProgress),
) -> Result<BackupResult, String> {
    let started = Instant::now();
    if !root.join(".iwae").is_dir() {
        return Err(tr!("IWAE Vault 가 아닌 폴더입니다.", "This folder is not an IWAE vault."));
    }
    let partial = part_path(dest);
    let (files, _) = collect(root, include_rebuildable, &[dest.to_path_buf(), partial.clone()]).map_err(|err| tr!("Vault 를 읽지 못했습니다: {err}", "Could not read the vault: {err}"))?;
    let bytes_total: u64 = files.iter().map(|file| file.size).sum();
    let prefix = root.file_name().map(|name| name.to_string_lossy().into_owned()).filter(|name| !name.is_empty()).unwrap_or_else(|| "vault".into());

    let mut skipped: Vec<String> = Vec::new();
    let result = (|| -> Result<(), String> {
        let output = File::create(&partial).map_err(|err| tr!("백업 파일을 만들지 못했습니다: {err}", "Could not create the backup file: {err}"))?;
        let mut zip = ZipWriter::new(BufWriter::with_capacity(CHUNK, output));
        let mut buffer = vec![0u8; CHUNK];
        let mut bytes_done = 0u64;
        let mut last_emit = Instant::now();
        for (index, file) in files.iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                return Err(tr!("백업을 취소했습니다.", "Backup canceled."));
            }
            if file.is_dir {
                let options = SimpleFileOptions::default().last_modified_time(zip_time(file.modified, utc_offset_minutes));
                zip.add_directory(format!("{prefix}/{}/", file.relative), options).map_err(|err| format!("{}: {err}", file.relative))?;
                continue;
            }
            // 열지 못하는 파일(다른 프로그램이 잠금) 하나로 전체 백업을 멈추지 않는다 — 항목을 만들기 전에 열어 보고 건너뛴다
            let source = match File::open(&file.absolute) {
                Ok(source) => source,
                Err(_) => {
                    skipped.push(file.relative.clone());
                    continue;
                }
            };
            let options = SimpleFileOptions::default()
                .compression_method(compression_for(&file.relative))
                .last_modified_time(zip_time(file.modified, utc_offset_minutes))
                .large_file(file.size >= u64::from(u32::MAX) - CHUNK as u64);
            zip.start_file(format!("{prefix}/{}", file.relative), options).map_err(|err| format!("{}: {err}", file.relative))?;
            let mut reader = BufReader::with_capacity(CHUNK, source);
            loop {
                let read = reader.read(&mut buffer).map_err(|err| tr!("{} 을 읽지 못했습니다: {err}", "Could not read {}: {err}", file.relative))?;
                if read == 0 {
                    break;
                }
                zip.write_all(&buffer[..read]).map_err(|err| tr!("백업 파일에 쓰지 못했습니다: {err}", "Could not write to the backup file: {err}"))?;
                bytes_done += read as u64;
                if last_emit.elapsed().as_millis() >= 120 {
                    if cancel.load(Ordering::Relaxed) {
                        return Err(tr!("백업을 취소했습니다.", "Backup canceled."));
                    }
                    last_emit = Instant::now();
                    progress(BackupProgress { phase: "write", files_done: index as u64, files_total: files.len() as u64, bytes_done, bytes_total, current: file.relative.clone() });
                }
            }
        }
        let mut writer = zip.finish().map_err(|err| tr!("백업 파일을 마무리하지 못했습니다: {err}", "Could not finish the backup file: {err}"))?;
        writer.flush().map_err(|err| tr!("백업 파일을 마무리하지 못했습니다: {err}", "Could not finish the backup file: {err}"))?;
        progress(BackupProgress { phase: "write", files_done: files.len() as u64, files_total: files.len() as u64, bytes_done: bytes_total, bytes_total, current: String::new() });
        Ok(())
    })();

    if let Err(error) = result {
        let _ = fs::remove_file(&partial);
        return Err(error);
    }
    if dest.exists() {
        fs::remove_file(dest).map_err(|err| {
            let _ = fs::remove_file(&partial);
            tr!("같은 이름의 파일을 바꾸지 못했습니다: {err}", "Could not replace the existing file with the same name: {err}")
        })?;
    }
    fs::rename(&partial, dest).map_err(|err| tr!("백업 파일 이름을 바꾸지 못했습니다: {err}", "Could not rename the backup file: {err}"))?;
    let archive_bytes = fs::metadata(dest).map(|meta| meta.len()).unwrap_or(0);
    Ok(BackupResult {
        path: dest.to_string_lossy().into_owned(),
        files: (files.iter().filter(|file| !file.is_dir).count() - skipped.len()) as u64,
        bytes: bytes_total - files.iter().filter(|file| skipped.contains(&file.relative)).map(|file| file.size).sum::<u64>(),
        archive_bytes,
        millis: started.elapsed().as_millis() as u64,
        skipped,
    })
}

/// 안전한 상대 경로 조각만 남긴다(`..`·드라이브·절대 경로는 거른다).
fn safe_parts(name: &str) -> Option<Vec<String>> {
    let path = Path::new(name);
    let mut parts = Vec::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_string_lossy().into_owned()),
            Component::CurDir => {}
            _ => return None,
        }
    }
    (!parts.is_empty()).then_some(parts)
}

/// 백업 zip 을 비어 있는(또는 없는) 폴더 `dest` 에 푼다. 모든 항목이 한 폴더 아래 있으면
/// 그 폴더를 벗겨 `dest` 가 곧 Vault 가 되게 한다.
pub fn restore_backup(archive: &Path, dest: &Path, cancel: &AtomicBool, progress: &dyn Fn(BackupProgress)) -> Result<RestoreResult, String> {
    if dest.exists() {
        let mut entries = fs::read_dir(dest).map_err(|err| tr!("복원할 폴더를 읽지 못했습니다: {err}", "Could not read the restore folder: {err}"))?;
        if entries.next().is_some() {
            return Err(tr!("복원할 폴더가 비어 있지 않습니다. 빈 폴더를 고르세요.", "The restore folder is not empty. Choose an empty folder."));
        }
    }
    let mut zip = ZipArchive::new(BufReader::new(File::open(archive).map_err(|err| tr!("백업 파일을 열지 못했습니다: {err}", "Could not open the backup file: {err}"))?))
        .map_err(|err| tr!("zip 파일이 아니거나 손상됐습니다: {err}", "Not a zip file, or the file is damaged: {err}"))?;

    let mut names = Vec::with_capacity(zip.len());
    let mut bytes_total = 0u64;
    for index in 0..zip.len() {
        let entry = zip.by_index_raw(index).map_err(|err| err.to_string())?;
        let parts = safe_parts(entry.name()).ok_or_else(|| tr!("안전하지 않은 경로가 들어 있습니다: {}", "Contains an unsafe path: {}", entry.name()))?;
        bytes_total += entry.size();
        names.push((parts, entry.is_dir()));
    }
    let first = names.first().map(|(parts, _)| parts[0].clone());
    let strip = first.as_ref().is_some_and(|top| names.iter().all(|(parts, is_dir)| &parts[0] == top && (parts.len() > 1 || *is_dir)));
    let has_meta = names.iter().any(|(parts, _)| parts.get(usize::from(strip)).is_some_and(|part| part == ".iwae"));
    if !has_meta {
        return Err(tr!("IWAE Vault 백업이 아닙니다(.iwae 폴더가 없습니다).", "Not an IWAE vault backup (no .iwae folder)."));
    }

    fs::create_dir_all(dest).map_err(|err| tr!("복원할 폴더를 만들지 못했습니다: {err}", "Could not create the restore folder: {err}"))?;
    let mut buffer = vec![0u8; CHUNK];
    let mut bytes_done = 0u64;
    let mut files = 0u64;
    let mut last_emit = Instant::now();
    let total = names.len() as u64;
    let mut skipped: Vec<String> = Vec::new();
    let mut claimed_files = std::collections::HashSet::new();
    let mut claimed_dirs = std::collections::HashSet::new();
    for (index, (parts, is_dir)) in names.iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            return Err(tr!("복원을 취소했습니다. 이미 푼 파일은 폴더에 남아 있습니다.", "Restore canceled. Files already extracted remain in the folder."));
        }
        let parts = if strip { &parts[1..] } else { &parts[..] };
        if parts.is_empty() {
            continue;
        }
        // 쓸 수 없는 이름이거나 앞서 푼 항목과 (대소문자를 무시하면) 같은 이름이면 풀지 않고 알린다
        if parts.iter().any(|part| unusable_name(part)) || !claim_name(&mut claimed_files, &mut claimed_dirs, parts, *is_dir) {
            skipped.push(parts.join("/"));
            continue;
        }
        let target = parts.iter().fold(dest.to_path_buf(), |path, part| path.join(part));
        if *is_dir {
            fs::create_dir_all(&target).map_err(|err| err.to_string())?;
            continue;
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let mut entry = zip.by_index(index).map_err(|err| err.to_string())?;
        let mut output = BufWriter::with_capacity(CHUNK, File::create(&target).map_err(|err| tr!("{} 을 만들지 못했습니다: {err}", "Could not create {}: {err}", target.display()))?);
        loop {
            let read = entry.read(&mut buffer).map_err(|err| tr!("{} 을 풀지 못했습니다: {err}", "Could not extract {}: {err}", parts.join("/")))?;
            if read == 0 {
                break;
            }
            output.write_all(&buffer[..read]).map_err(|err| err.to_string())?;
            bytes_done += read as u64;
            if last_emit.elapsed().as_millis() >= 120 {
                last_emit = Instant::now();
                progress(BackupProgress { phase: "restore", files_done: index as u64, files_total: total, bytes_done, bytes_total, current: parts.join("/") });
            }
        }
        output.flush().map_err(|err| err.to_string())?;
        files += 1;
    }
    progress(BackupProgress { phase: "restore", files_done: total, files_total: total, bytes_done: bytes_total, bytes_total, current: String::new() });
    Ok(RestoreResult { path: dest.to_string_lossy().into_owned(), files, bytes: bytes_done, skipped })
}

/// Windows 가 이름을 바꿔 버리거나(끝의 `.`·공백) 다른 곳에 쓰거나(`:` = 대체 데이터 스트림) 거부하는 이름 조각.
/// 어느 PC 에서 풀어도 같은 결과가 되게 모든 플랫폼에서 같은 규칙을 쓴다
fn unusable_name(part: &str) -> bool {
    is_device_name(part)
        || part.ends_with('.') || part.ends_with(' ') || part.chars().any(|ch| ch.is_control() || ":*?\"<>|".contains(ch))
}

/// `nul`, `CON.txt` 처럼 Windows 가 장치로 여기는 이름(확장자·끝의 점·공백이 붙어도 같다).
/// 이런 이름의 파일을 만들면 실제로는 장치에 써서 아무것도 남지 않는다.
fn is_device_name(part: &str) -> bool {
    let stem = part.split('.').next().unwrap_or("").trim_end_matches(' ').to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$")
        || ["COM", "LPT"].iter().any(|prefix| {
            stem.strip_prefix(prefix).is_some_and(|rest| matches!(rest, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"))
        })
}

/// 이 경로를 쓰기로 하고 true. 앞서 쓰기로 한 파일과 이름이 겹치면(대소문자 무시) 쓰지 않고 false.
/// 같은 폴더 이름끼리는 겹쳐도 합쳐지므로 괜찮다. 파일과 폴더가 같은 이름이어도 안 된다
fn claim_name(files: &mut std::collections::HashSet<String>, dirs: &mut std::collections::HashSet<String>, parts: &[String], is_dir: bool) -> bool {
    let keys: Vec<String> = (1..=parts.len()).map(|count| parts[..count].join("/").to_lowercase()).collect();
    let last = keys.len() - 1;
    // 위쪽 폴더 자리에 이미 파일이 있다
    if keys[..last].iter().any(|key| files.contains(key)) {
        return false;
    }
    if is_dir {
        if files.contains(&keys[last]) {
            return false;
        }
        dirs.extend(keys);
    } else {
        if files.contains(&keys[last]) || dirs.contains(&keys[last]) {
            return false;
        }
        dirs.extend(keys[..last].iter().cloned());
        files.insert(keys[last].clone());
    }
    true
}

fn trash_dir(root: &Path) -> PathBuf {
    root.join(".iwae").join("trash")
}

fn dir_size(path: &Path) -> (u64, u64) {
    let Ok(meta) = fs::symlink_metadata(path) else { return (0, 0) };
    if meta.is_file() {
        return (1, meta.len());
    }
    if !meta.is_dir() {
        return (0, 0);
    }
    let mut total = (0, 0);
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.filter_map(Result::ok) {
            let (files, bytes) = dir_size(&entry.path());
            total.0 += files;
            total.1 += bytes;
        }
    }
    total
}

pub fn trash_stats(root: &Path) -> Result<TrashStats, String> {
    let dir = trash_dir(root);
    if !dir.is_dir() {
        return Ok(TrashStats { entries: 0, notes: 0, files: 0, bytes: 0 });
    }
    let entries = fs::read_to_string(dir.join("index.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|value| value.get("entries").and_then(|entries| entries.as_array()).map(|entries| entries.len() as u64))
        .unwrap_or(0);
    let mut files = 0;
    let mut bytes = 0;
    for entry in fs::read_dir(&dir).map_err(|err| tr!("휴지통을 읽지 못했습니다: {err}", "Could not read the trash: {err}"))?.filter_map(Result::ok) {
        if entry.file_name() == "index.json" {
            continue;
        }
        let (count, size) = dir_size(&entry.path());
        files += count;
        bytes += size;
    }
    Ok(TrashStats { entries, notes: count_notes(&dir.join("notes")), files, bytes })
}

/// 폴더째 옮긴 것까지 센다
fn count_notes(dir: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(dir) else { return 0 };
    entries
        .filter_map(Result::ok)
        .map(|entry| match entry.file_type() {
            Ok(kind) if kind.is_dir() => count_notes(&entry.path()),
            Ok(_) => u64::from(entry.file_name().to_string_lossy().to_ascii_lowercase().ends_with(".iwnote")),
            Err(_) => 0,
        })
        .sum()
}

/// 휴지통의 파일을 모두 영구히 지우고 목록을 비운다. 지운 양을 돌려준다.
pub fn empty_trash(root: &Path) -> Result<TrashStats, String> {
    let before = trash_stats(root)?;
    let dir = trash_dir(root);
    if !dir.is_dir() {
        return Ok(before);
    }
    let mut failures = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|err| tr!("휴지통을 읽지 못했습니다: {err}", "Could not read the trash: {err}"))?.filter_map(Result::ok) {
        if entry.file_name() == "index.json" {
            continue;
        }
        let path = entry.path();
        let removed = match fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_dir() => fs::remove_dir_all(&path),
            Ok(_) => fs::remove_file(&path),
            Err(err) => Err(err),
        };
        if let Err(err) = removed {
            failures.push(format!("{}: {err}", entry.file_name().to_string_lossy()));
        }
    }
    fs::write(dir.join("index.json"), "{\n  \"version\": 1,\n  \"entries\": []\n}\n").map_err(|err| tr!("휴지통 목록을 비우지 못했습니다: {err}", "Could not clear the trash list: {err}"))?;
    if !failures.is_empty() {
        return Err(tr!("일부 파일을 지우지 못했습니다: {}", "Some files could not be deleted: {}", failures.join(", ")));
    }
    Ok(before)
}

struct RunningGuard<'a>(&'a AtomicBool);
impl Drop for RunningGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

fn begin(state: &BackupState) -> Result<(), String> {
    if state.running.swap(true, Ordering::SeqCst) {
        return Err(tr!("이미 백업이나 복원이 진행 중입니다.", "A backup or restore is already in progress."));
    }
    state.cancel.store(false, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn vault_backup_estimate(ai: State<'_, AiState>, include_index: bool) -> Result<BackupEstimate, String> {
    let root = vault_root(&ai)?;
    tauri::async_runtime::spawn_blocking(move || estimate(&root, include_index)).await.map_err(|err| err.to_string())?
}

/// 진행은 `vault-backup-progress` 이벤트로 온다.
#[tauri::command]
pub async fn vault_backup_create(app: AppHandle, ai: State<'_, AiState>, state: State<'_, BackupState>, dest: String, include_index: bool, utc_offset_minutes: Option<i32>) -> Result<BackupResult, String> {
    let root = vault_root(&ai)?;
    let dest = PathBuf::from(dest);
    if !dest.is_absolute() {
        return Err(tr!("저장 위치가 올바르지 않습니다.", "Invalid save location."));
    }
    crate::fs_scope::ensure_allowed(&app, &dest)?;
    begin(&state)?;
    let _guard = RunningGuard(&state.running);
    let cancel = state.cancel.clone();
    tauri::async_runtime::spawn_blocking(move || {
        create_backup(&root, &dest, include_index, utc_offset_minutes.unwrap_or(0).clamp(-14 * 60, 14 * 60), &cancel, &|progress| {
            let _ = app.emit(PROGRESS_EVENT, progress);
        })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn vault_backup_restore(app: AppHandle, state: State<'_, BackupState>, archive: String, dest: String) -> Result<RestoreResult, String> {
    let (archive, dest) = (PathBuf::from(archive), PathBuf::from(dest));
    if !archive.is_absolute() || !dest.is_absolute() {
        return Err(tr!("경로가 올바르지 않습니다.", "Invalid path."));
    }
    crate::fs_scope::ensure_all_allowed(&app, [&archive, &dest])?;
    begin(&state)?;
    let _guard = RunningGuard(&state.running);
    let cancel = state.cancel.clone();
    tauri::async_runtime::spawn_blocking(move || {
        restore_backup(&archive, &dest, &cancel, &|progress| {
            let _ = app.emit(PROGRESS_EVENT, progress);
        })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub fn vault_backup_cancel(state: State<'_, BackupState>) {
    state.cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn vault_trash_stats(ai: State<'_, AiState>) -> Result<TrashStats, String> {
    let root = vault_root(&ai)?;
    tauri::async_runtime::spawn_blocking(move || trash_stats(&root)).await.map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn vault_trash_empty(ai: State<'_, AiState>) -> Result<TrashStats, String> {
    let root = vault_root(&ai)?;
    tauri::async_runtime::spawn_blocking(move || empty_trash(&root)).await.map_err(|err| err.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_backup_dir_accepts_both_language_names() {
        let docs = Path::new("C:/Users/me/Documents");
        assert!(is_default_backup_dir_in(docs, &docs.join("IWAE 백업")));
        assert!(is_default_backup_dir_in(docs, &docs.join("IWAE Backups")));
        assert!(!is_default_backup_dir_in(docs, &docs.join("Other")));
        assert!(!is_default_backup_dir_in(docs, &Path::new("D:/x").join("IWAE Backups")));
    }

    fn temp_dir(name: &str) -> PathBuf {
        let unique = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("iwae-backup-{name}-{unique}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_vault() -> PathBuf {
        let root = temp_dir("vault").join("MyVault");
        fs::create_dir_all(root.join(".iwae/index")).unwrap();
        fs::create_dir_all(root.join(".iwae/cache/pages")).unwrap();
        fs::create_dir_all(root.join(".iwae/trash/folder")).unwrap();
        fs::create_dir_all(root.join("docs")).unwrap();
        fs::write(root.join(".iwae/index.json"), "{\"version\":1,\"entries\":[]}").unwrap();
        fs::write(root.join(".iwae/index/settings.json"), "{}").unwrap();
        fs::write(root.join(".iwae/index/rag.sqlite"), vec![7u8; 5000]).unwrap();
        fs::write(root.join(".iwae/cache/pages/1.png"), vec![1u8; 300]).unwrap();
        fs::write(root.join("docs/a.pdf"), b"%PDF-1.7 hello".repeat(1000)).unwrap();
        fs::write(root.join("notes.md"), "# 노트\n본문").unwrap();
        fs::write(root.join(".iwae/trash/index.json"), "{\"version\":1,\"entries\":[{\"id\":\"x\"}]}").unwrap();
        fs::write(root.join(".iwae/trash/x-old.pdf"), vec![0u8; 100]).unwrap();
        fs::write(root.join(".iwae/trash/folder/y.md"), vec![0u8; 20]).unwrap();
        root
    }

    #[test]
    fn rebuildable_paths_are_only_index_databases_and_cache() {
        assert!(is_rebuildable(".iwae/index/rag.sqlite"));
        assert!(is_rebuildable(".iwae/index/rag.sqlite-wal"));
        assert!(is_rebuildable(".iwae/cache/x/y.png"));
        assert!(!is_rebuildable(".iwae/index/settings.json"));
        assert!(!is_rebuildable(".iwae/index.json"));
        assert!(!is_rebuildable("docs/rag.sqlite"));
    }

    #[test]
    fn zip_time_converts_unix_seconds() {
        let time = UNIX_EPOCH + std::time::Duration::from_secs(1_760_000_000); // 2025-10-09 08:53:20 UTC
        let converted = zip_time(Some(time), 0);
        assert_eq!(zip_time(Some(time), 540).hour(), 17);
        assert_eq!((converted.year(), converted.month(), converted.day()), (2025, 10, 9));
        assert_eq!((converted.hour(), converted.minute(), converted.second()), (8, 53, 20));
    }

    #[test]
    fn backup_round_trips_and_can_skip_rebuildable_files() {
        let root = sample_vault();
        let out = temp_dir("out");
        let estimate_all = estimate(&root, true).unwrap();
        let estimate_small = estimate(&root, false).unwrap();
        assert_eq!(estimate_all.rebuildable_bytes, 5300);
        assert_eq!(estimate_all.bytes - estimate_small.bytes, 5300);

        let dest = out.join("backup.zip");
        let cancel = AtomicBool::new(false);
        let result = create_backup(&root, &dest, false, 0, &cancel, &|_| {}).unwrap();
        assert_eq!(result.files, estimate_small.files);
        assert!(!part_path(&dest).exists());

        let mut archive = ZipArchive::new(File::open(&dest).unwrap()).unwrap();
        let names: Vec<String> = (0..archive.len()).map(|i| archive.by_index(i).unwrap().name().to_string()).collect();
        assert!(names.contains(&"MyVault/docs/a.pdf".to_string()));
        assert!(names.contains(&"MyVault/.iwae/index/settings.json".to_string()));
        assert!(!names.iter().any(|name| name.ends_with("rag.sqlite") || name.contains("/cache/")));

        let restored = out.join("restored");
        let restore = restore_backup(&dest, &restored, &cancel, &|_| {}).unwrap();
        assert_eq!(restore.files, result.files);
        assert_eq!(fs::read(restored.join("docs/a.pdf")).unwrap(), fs::read(root.join("docs/a.pdf")).unwrap());
        assert_eq!(fs::read_to_string(restored.join("notes.md")).unwrap(), "# 노트\n본문");

        // 비어 있지 않은 폴더에는 풀지 않는다
        assert!(restore_backup(&dest, &restored, &cancel, &|_| {}).is_err());
        let _ = fs::remove_dir_all(root.parent().unwrap());
        let _ = fs::remove_dir_all(out);
    }

    #[test]
    fn cancelled_backup_leaves_no_files() {
        let root = sample_vault();
        let out = temp_dir("cancel");
        let dest = out.join("backup.zip");
        let cancel = AtomicBool::new(true);
        assert!(create_backup(&root, &dest, true, 0, &cancel, &|_| {}).is_err());
        assert!(!dest.exists() && !part_path(&dest).exists());
        let _ = fs::remove_dir_all(root.parent().unwrap());
        let _ = fs::remove_dir_all(out);
    }

    #[test]
    fn backup_inside_vault_skips_itself() {
        let root = sample_vault();
        let dest = root.join("backup.zip");
        let cancel = AtomicBool::new(false);
        create_backup(&root, &dest, true, 0, &cancel, &|_| {}).unwrap();
        let mut archive = ZipArchive::new(File::open(&dest).unwrap()).unwrap();
        assert!((0..archive.len()).all(|i| !archive.by_index(i).unwrap().name().contains("backup.zip")));
        let _ = fs::remove_dir_all(root.parent().unwrap());
    }

    #[test]
    fn restore_rejects_archives_without_vault_metadata_or_with_unsafe_paths() {
        let out = temp_dir("bad");
        let path = out.join("bad.zip");
        let mut zip = ZipWriter::new(File::create(&path).unwrap());
        zip.start_file("x/readme.txt", SimpleFileOptions::default()).unwrap();
        zip.write_all(b"hi").unwrap();
        zip.finish().unwrap();
        let cancel = AtomicBool::new(false);
        assert!(restore_backup(&path, &out.join("r1"), &cancel, &|_| {}).unwrap_err().contains(".iwae"));
        assert!(safe_parts("../evil.txt").is_none());
        assert!(safe_parts("C:/evil.txt").is_none() || cfg!(not(windows)));
        let _ = fs::remove_dir_all(out);
    }

    #[test]
    fn trash_stats_and_empty() {
        let root = sample_vault();
        assert_eq!(trash_stats(&root).unwrap(), TrashStats { entries: 1, notes: 0, files: 2, bytes: 120 });
        let removed = empty_trash(&root).unwrap();
        assert_eq!(removed.bytes, 120);
        assert_eq!(trash_stats(&root).unwrap(), TrashStats { entries: 0, notes: 0, files: 0, bytes: 0 });
        assert!(root.join(".iwae/trash/index.json").exists());
        let _ = fs::remove_dir_all(root.parent().unwrap());
    }

    #[test]
    fn trashed_memo_notes_are_counted() {
        let root = sample_vault();
        let notes = root.join(".iwae/trash/notes");
        fs::create_dir_all(notes.join("1-folder")).unwrap();
        fs::write(notes.join("1-a.iwnote"), "{}").unwrap();
        fs::write(notes.join("1-a.iwnote.why.json"), "{}").unwrap();
        fs::write(notes.join("1-folder/b.iwnote"), "{}").unwrap();
        assert_eq!(trash_stats(&root).unwrap().notes, 2);
        empty_trash(&root).unwrap();
        assert_eq!(trash_stats(&root).unwrap().notes, 0);
        let _ = fs::remove_dir_all(root.parent().unwrap());
    }
}

/// 자동 백업 한 번의 결과: 만든 백업과, 보관 개수를 넘어 지운 옛 자동 백업
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoBackupResult {
    pub backup: BackupResult,
    pub removed: Vec<String>,
}

/// 자동 백업 파일 이름: `<Vault 이름>-<경로 해시 8자리>-auto-YYYY-MM-DD-HHMM.zip`. 지울 때도 이 Vault 의 이 모양만 지운다
/// (손으로 만든 백업이나 다른 Vault 의 백업은 건드리지 않는다). 모든 Vault 가 같은 기본 폴더를 쓰므로
/// 폴더 이름만으로는 Vault 를 가를 수 없어 경로 해시를 넣는다.
/// 해시가 없던 옛 이름(`<Vault 이름>-auto-…`)은 어느 Vault 의 것인지 알 수 없어 지우지 않는다(파일은 그대로 두고 복원할 수 있다)
fn auto_backup_prefix(root: &Path) -> String {
    let name = root.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    let safe: String = name.chars().map(|ch| if "\\/:*?\"<>|".contains(ch) { '_' } else { ch }).collect();
    let normalized = root.to_string_lossy().replace('\\', "/").trim_end_matches('/').to_lowercase();
    let digest = crate::storage::sha256_hex(normalized.as_bytes());
    format!("{}-{}-auto-", if safe.trim().is_empty() { "vault" } else { safe.trim() }, &digest[..8])
}

/// `dir` 이 Vault 안인가(대소문자 무시 — Windows·macOS 경로는 대소문자를 가리지 않는다)
fn is_inside_vault(dir: &Path, root: &Path) -> bool {
    if dir.starts_with(root) {
        return true;
    }
    if cfg!(any(windows, target_os = "macos")) {
        let normalize = |path: &Path| path.to_string_lossy().replace('\\', "/").trim_end_matches('/').to_lowercase();
        let (dir, root) = (normalize(dir), normalize(root));
        return dir == root || dir.starts_with(&format!("{root}/"));
    }
    false
}

/// `dir` 안의 자동 백업 중 새것 `keep` 개만 남기고 지운다. 지운 파일 경로
pub fn prune_auto_backups(dir: &Path, prefix: &str, keep: usize) -> Vec<String> {
    prune_auto_backups_except(dir, prefix, keep, None)
}

/// [`prune_auto_backups`] 와 같되 `protect`(방금 만든 백업)는 무슨 일이 있어도 지우지 않고 남길 개수에 센다.
/// 새것인지는 파일 수정 시각으로 가린다(수정 시각이 같거나 못 읽으면 이름순). 이름의 시각은 그 PC 의 벽시계라
/// 서쪽으로 시간대를 옮기거나 일광절약시간이 끝나거나 시계를 고치면 나중에 만든 백업이 이름으로는 더 옛것이 된다.
pub fn prune_auto_backups_except(dir: &Path, prefix: &str, keep: usize, protect: Option<&Path>) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let found: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            let name = path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
            path.is_file() && name.starts_with(prefix) && name.ends_with(".zip")
        })
        .collect();
    let modified = |path: &Path| std::fs::metadata(path).and_then(|meta| meta.modified()).ok();
    let mut found: Vec<(Option<std::time::SystemTime>, PathBuf)> = found.into_iter().map(|path| (modified(&path), path)).collect();
    // 오래된 것부터. 시각을 못 읽은 것은 가장 오래된 쪽에 두고, 같은 시각이면 이름순
    found.sort();
    let excess = found.len().saturating_sub(keep.max(1));
    found
        .into_iter()
        .filter(|(_, path)| protect.is_none_or(|protected| !same_path(path, protected)))
        .take(excess)
        .map(|(_, path)| path)
        .filter_map(|path| std::fs::remove_file(&path).ok().map(|_| path.to_string_lossy().into_owned()))
        .collect()
}

/// 빠진 파일이 있는 백업 뒤에는 옛 백업을 지우지 않는다(그 파일이 든 마지막 백업일 수 있다)
fn prune_after_auto_backup(dir: &Path, prefix: &str, keep: usize, dest: &Path, skipped: &[String]) -> Vec<String> {
    if !skipped.is_empty() {
        return Vec::new();
    }
    prune_auto_backups_except(dir, prefix, keep, Some(dest))
}

/// 이름의 시각은 분 단위라 같은 분(또는 일광절약시간이 끝나 되풀이되는 시각)에 만든 백업이 서로 덮어쓰지 않게,
/// 이미 있으면 `-2`, `-3` … 을 붙인다.
fn unused_backup_path(dir: &Path, prefix: &str, stamp: &str) -> PathBuf {
    let first = dir.join(format!("{prefix}{stamp}.zip"));
    if !first.exists() {
        return first;
    }
    (2..1000)
        .map(|n| dir.join(format!("{prefix}{stamp}-{n}.zip")))
        .find(|path| !path.exists())
        .unwrap_or(first)
}

/// 자동 백업: `dir` 폴더(없으면 만든다)에 전체 백업을 하나 만들고, 자동 백업을 `keep` 개만 남긴다.
/// `stamp` 는 웹뷰가 준 현지 시각 글자(YYYY-MM-DD-HHMM)
/// 자동 백업의 기본 폴더(문서\IWAE 백업)인가 — 프런트(useAutoBackup)가 처음 정하는 위치와 같아야 한다
fn is_default_backup_dir(app: &AppHandle, dir: &Path) -> bool {
    use tauri::Manager;
    app.path().document_dir().is_ok_and(|documents| is_default_backup_dir_in(&documents, dir))
}

/// 화면 언어에 따라 프런트가 정하는 기본 폴더 이름은 둘이다(한국어 「IWAE 백업」, 영어 「IWAE Backups」)
fn is_default_backup_dir_in(documents: &Path, dir: &Path) -> bool {
    dir == documents.join("IWAE 백업") || dir == documents.join("IWAE Backups")
}

#[tauri::command]
pub async fn vault_backup_auto(
    app: AppHandle,
    ai: State<'_, AiState>,
    state: State<'_, BackupState>,
    dir: String,
    stamp: String,
    keep: u32,
    include_index: bool,
    utc_offset_minutes: Option<i32>,
) -> Result<AutoBackupResult, String> {
    let root = vault_root(&ai)?;
    let dir = PathBuf::from(dir);
    if !dir.is_absolute() {
        return Err(tr!("자동 백업 폴더가 올바르지 않습니다.", "Invalid auto-backup folder."));
    }
    // 처음 쓸 때의 기본 폴더(문서\IWAE 백업)는 사용자가 대화상자로 고른 적이 없어 범위에 없다. 그 폴더만 예외로 둔다
    if !is_default_backup_dir(&app, &dir) {
        crate::fs_scope::ensure_allowed(&app, &dir)?;
    }
    if !stamp.chars().all(|ch| ch.is_ascii_digit() || ch == '-') || stamp.len() > 20 {
        return Err(tr!("시각 형식이 올바르지 않습니다.", "Invalid timestamp format."));
    }
    // Vault 안에 백업을 두면 다음 백업이 그것까지 묶어 점점 커진다
    if is_inside_vault(&dir, &root) {
        return Err(tr!("자동 백업 폴더는 Vault 밖이어야 합니다.", "The auto-backup folder must be outside the vault."));
    }
    begin(&state)?;
    let _guard = RunningGuard(&state.running);
    let cancel = state.cancel.clone();
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::create_dir_all(&dir).map_err(|err| tr!("자동 백업 폴더를 만들지 못했습니다: {err}", "Could not create the auto-backup folder: {err}"))?;
        let prefix = auto_backup_prefix(&root);
        let dest = unused_backup_path(&dir, &prefix, &stamp);
        let backup = create_backup(&root, &dest, include_index, utc_offset_minutes.unwrap_or(0).clamp(-14 * 60, 14 * 60), &cancel, &|progress| {
            let _ = app.emit(PROGRESS_EVENT, progress);
        })?;
        let removed = prune_after_auto_backup(&dir, &prefix, keep.clamp(1, 100) as usize, &dest, &backup.skipped);
        Ok(AutoBackupResult { backup, removed })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg(test)]
mod auto_tests {
    use super::*;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("iwae-{name}-{}-{}", std::process::id(), SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// 이름의 시각(현지 시계)과 상관없이 `hours` 시간 전에 만든 백업처럼 수정 시각을 정한다
    fn backup_made(dir: &Path, name: &str, hours_ago: u64) -> PathBuf {
        let path = dir.join(name);
        std::fs::write(&path, name).unwrap();
        let when = SystemTime::now() - Duration::from_secs(hours_ago * 3600);
        std::fs::OpenOptions::new().write(true).open(&path).unwrap().set_modified(when).unwrap();
        path
    }

    #[test]
    fn a_backup_made_after_moving_west_is_not_pruned_as_the_oldest() {
        // 서울에서 21:00, 23:00 에 만든 뒤 시간대가 서쪽으로 옮겨 가 이름의 시각이 10:00 인 새 백업이 생겼다
        let dir = scratch("prune-west");
        let prefix = "Vault-0123abcd-auto-";
        backup_made(&dir, &format!("{prefix}2026-11-15-2100.zip"), 6);
        backup_made(&dir, &format!("{prefix}2026-11-15-2300.zip"), 4);
        let newest = backup_made(&dir, &format!("{prefix}2026-11-15-1000.zip"), 0);
        let removed = prune_auto_backups_except(&dir, prefix, 2, Some(&newest));
        assert_eq!(removed.len(), 1);
        assert!(removed[0].ends_with("2026-11-15-2100.zip"), "{removed:?}");
        assert!(newest.exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_backup_made_after_the_dst_fall_back_survives() {
        let dir = scratch("prune-dst");
        let prefix = "Vault-0123abcd-auto-";
        backup_made(&dir, &format!("{prefix}2026-11-01-0120.zip"), 3);
        backup_made(&dir, &format!("{prefix}2026-11-01-0150.zip"), 2);
        let newest = backup_made(&dir, &format!("{prefix}2026-11-01-0110.zip"), 0);
        // 보호하지 않아도 수정 시각으로 새것이 가려진다
        let removed = prune_auto_backups(&dir, prefix, 2);
        assert_eq!(removed.len(), 1);
        assert!(removed[0].ends_with("2026-11-01-0120.zip"), "{removed:?}");
        assert!(newest.exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn the_backup_just_written_is_never_pruned_even_with_an_older_modified_time() {
        // 시계를 앞으로 돌려 놓았다가 고쳤다면 방금 만든 파일의 시각이 다른 것보다 옛것일 수 있다
        let dir = scratch("prune-protect");
        let prefix = "Vault-0123abcd-auto-";
        backup_made(&dir, &format!("{prefix}2026-11-15-0900.zip"), 1);
        backup_made(&dir, &format!("{prefix}2026-11-15-0800.zip"), 2);
        let just_written = backup_made(&dir, &format!("{prefix}2026-11-15-0700.zip"), 30);
        let removed = prune_auto_backups_except(&dir, prefix, 2, Some(&just_written));
        assert!(just_written.exists(), "방금 만든 백업은 남는다: {removed:?}");
        assert_eq!(removed.len(), 1);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn prune_still_orders_by_name_when_modified_times_are_equal() {
        let dir = scratch("prune-tie");
        let prefix = "V-auto-";
        let when = SystemTime::now() - Duration::from_secs(60);
        for name in ["V-auto-2026-03-01-0000.zip", "V-auto-2026-01-01-0000.zip", "V-auto-2026-02-01-0000.zip"] {
            let path = dir.join(name);
            std::fs::write(&path, b"x").unwrap();
            std::fs::OpenOptions::new().write(true).open(&path).unwrap().set_modified(when).unwrap();
        }
        let removed = prune_auto_backups(&dir, prefix, 2);
        assert_eq!(removed.len(), 1);
        assert!(removed[0].ends_with("V-auto-2026-01-01-0000.zip"), "{removed:?}");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn two_backups_in_the_same_minute_get_different_names() {
        let dir = scratch("same-minute");
        let first = unused_backup_path(&dir, "V-auto-", "2026-11-01-0130");
        assert!(first.ends_with("V-auto-2026-11-01-0130.zip"));
        std::fs::write(&first, b"first").unwrap();
        let second = unused_backup_path(&dir, "V-auto-", "2026-11-01-0130");
        assert!(second.ends_with("V-auto-2026-11-01-0130-2.zip"), "{second:?}");
        std::fs::write(&second, b"second").unwrap();
        let third = unused_backup_path(&dir, "V-auto-", "2026-11-01-0130");
        assert!(third.ends_with("V-auto-2026-11-01-0130-3.zip"));
        assert_eq!(std::fs::read(&first).unwrap(), b"first", "먼저 만든 백업은 덮이지 않는다");
        // 이 이름들은 모두 자동 백업으로 알아본다
        assert_eq!(prune_auto_backups(&dir, "V-auto-", 1).len(), 1);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_backup_with_skipped_files_prunes_nothing() {
        let dir = scratch("prune-skipped");
        let prefix = "V-auto-";
        backup_made(&dir, "V-auto-2026-01-01-0000.zip", 3);
        backup_made(&dir, "V-auto-2026-02-01-0000.zip", 2);
        let newest = backup_made(&dir, "V-auto-2026-03-01-0000.zip", 0);
        assert!(prune_after_auto_backup(&dir, prefix, 1, &newest, &["locked.md".into()]).is_empty());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 3);
        assert_eq!(prune_after_auto_backup(&dir, prefix, 1, &newest, &[]).len(), 2);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn prune_keeps_the_newest_auto_backups_only() {
        let dir = std::env::temp_dir().join(format!("iwae-prune-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for name in ["V-auto-2026-01-01-0000.zip", "V-auto-2026-02-01-0000.zip", "V-auto-2026-03-01-0000.zip", "V-backup-2020-01-01-0000.zip", "other.zip"] {
            std::fs::write(dir.join(name), b"x").unwrap();
        }
        let removed = prune_auto_backups(&dir, "V-auto-", 2);
        assert_eq!(removed.len(), 1);
        assert!(removed[0].ends_with("V-auto-2026-01-01-0000.zip"));
        assert!(dir.join("V-backup-2020-01-01-0000.zip").exists());
        assert!(dir.join("other.zip").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn auto_prefix_has_the_vault_folder_name_and_a_stable_per_path_hash() {
        let prefix = auto_backup_prefix(Path::new("C:/x/My Vault"));
        assert!(prefix.starts_with("My Vault-") && prefix.ends_with("-auto-"), "{prefix}");
        assert_eq!(prefix.len(), "My Vault-".len() + 8 + "-auto-".len());
        // 같은 경로(구분자·대소문자·끝 슬래시만 다름)는 같고, 폴더 이름이 같아도 위치가 다르면 다르다
        assert_eq!(prefix, auto_backup_prefix(Path::new(r"c:\X\My Vault\")));
        assert_ne!(prefix, auto_backup_prefix(Path::new("D:/y/My Vault")));
    }

    #[test]
    fn two_vaults_with_the_same_folder_name_never_prune_each_other() {
        let dir = std::env::temp_dir().join(format!("iwae-prune-two-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let a = auto_backup_prefix(Path::new("C:/work/Notes"));
        let b = auto_backup_prefix(Path::new("D:/home/Notes"));
        for stamp in ["2026-01-01-0000", "2026-02-01-0000", "2026-03-01-0000"] {
            std::fs::write(dir.join(format!("{a}{stamp}.zip")), b"a").unwrap();
            std::fs::write(dir.join(format!("{b}{stamp}.zip")), b"b").unwrap();
        }
        // 해시가 없던 옛 형식은 어느 Vault 의 것인지 몰라 건드리지 않는다
        std::fs::write(dir.join("Notes-auto-2020-01-01-0000.zip"), b"old").unwrap();
        let removed = prune_auto_backups(&dir, &a, 1);
        assert_eq!(removed.len(), 2);
        assert!(removed.iter().all(|path| path.contains(&a)));
        let left = std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(left, 3 + 1 + 1); // b 의 3개 + a 의 1개 + 옛 형식 1개
        assert!(dir.join("Notes-auto-2020-01-01-0000.zip").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_inside_vault_check_ignores_case_on_windows_and_macos() {
        assert!(is_inside_vault(Path::new("C:/Vault/backups"), Path::new("C:/Vault")));
        assert!(!is_inside_vault(Path::new("C:/Vault2/backups"), Path::new("C:/Vault")));
        if cfg!(any(windows, target_os = "macos")) {
            assert!(is_inside_vault(Path::new("c:/vault/Backups"), Path::new("C:/Vault")));
            assert!(is_inside_vault(Path::new(r"C:\VAULT"), Path::new("C:/Vault")));
        }
    }
}

#[cfg(test)]
mod restore_and_skip_tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let unique = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("iwae-backup-{name}-{unique}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_zip(path: &Path, entries: &[(&str, &str)]) {
        let mut zip = ZipWriter::new(File::create(path).unwrap());
        for (name, body) in entries {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn restore_keeps_the_first_of_colliding_names_and_reports_the_rest() {
        let out = temp_dir("collide");
        let archive = out.join("b.zip");
        write_zip(
            &archive,
            &[
                ("V/.iwae/index.json", "{}"),
                ("V/Plan.md", "first"),
                ("V/plan.md", "second"),
                ("V/trailing.", "dot"),
                ("V/ads.md:hidden", "ads"),
                ("V/Docs/a.md", "a"),
                ("V/docs/b.md", "b"),
                ("V/Docs", "file named like a folder"),
            ],
        );
        let restored = out.join("r");
        let result = restore_backup(&archive, &restored, &AtomicBool::new(false), &|_| {}).unwrap();
        assert_eq!(fs::read_to_string(restored.join("Plan.md")).unwrap(), "first");
        assert_eq!(fs::read_to_string(restored.join("Docs/a.md")).unwrap(), "a");
        assert_eq!(fs::read_to_string(restored.join("Docs/b.md")).unwrap(), "b", "same-named folders merge");
        assert_eq!(result.files, 4); // index.json, Plan.md, a.md, b.md
        assert_eq!(result.skipped, vec!["plan.md", "trailing.", "ads.md:hidden", "Docs"]);
        assert!(!restored.join("trailing").exists());
        let _ = fs::remove_dir_all(out);
    }

    #[test]
    fn clean_archives_report_no_skipped_names() {
        let out = temp_dir("clean");
        let archive = out.join("b.zip");
        write_zip(&archive, &[("V/.iwae/index.json", "{}"), ("V/a.md", "a")]);
        let result = restore_backup(&archive, &out.join("r"), &AtomicBool::new(false), &|_| {}).unwrap();
        assert!(result.skipped.is_empty());
        assert!(!serde_json::to_string(&result).unwrap().contains("skipped"));
        let _ = fs::remove_dir_all(out);
    }

    /// 다른 프로그램이 잠근 파일이 있어도 백업은 끝나고, 못 담은 파일을 알린다
    #[cfg(windows)]
    #[test]
    fn a_locked_file_is_skipped_and_reported_instead_of_failing_the_backup() {
        use std::os::windows::fs::OpenOptionsExt;
        let root = temp_dir("locked").join("V");
        fs::create_dir_all(root.join(".iwae")).unwrap();
        fs::write(root.join(".iwae/index.json"), "{}").unwrap();
        fs::write(root.join("ok.md"), "ok").unwrap();
        fs::write(root.join("locked.md"), "locked").unwrap();
        // 공유 없이(0) 열어 다른 열기를 모두 막는다
        let holder = fs::OpenOptions::new().read(true).write(true).share_mode(0).open(root.join("locked.md")).unwrap();
        let dest = root.parent().unwrap().join("out.zip");
        let result = create_backup(&root, &dest, true, 0, &AtomicBool::new(false), &|_| {}).unwrap();
        assert_eq!(result.skipped, vec!["locked.md"]);
        assert_eq!(result.files, 2);
        let mut archive = ZipArchive::new(File::open(&dest).unwrap()).unwrap();
        let names: Vec<String> = (0..archive.len()).map(|i| archive.by_index(i).unwrap().name().to_string()).collect();
        assert!(names.contains(&"V/ok.md".to_string()) && !names.contains(&"V/locked.md".to_string()), "{names:?}");
        drop(holder);
        let _ = fs::remove_dir_all(root.parent().unwrap());
    }

    #[test]
    fn empty_folders_survive_a_backup_and_restore_and_are_not_counted_as_files() {
        let root = temp_dir("empty-dirs").join("V");
        fs::create_dir_all(root.join(".iwae/index")).unwrap();
        fs::create_dir_all(root.join(".iwae/cache/pages")).unwrap();
        fs::write(root.join(".iwae/index.json"), "{}").unwrap();
        fs::create_dir_all(root.join("빈 폴더")).unwrap();
        fs::create_dir_all(root.join("Projects/2026/drafts")).unwrap();
        fs::write(root.join("Projects/a.md"), "a").unwrap();
        let dest = root.parent().unwrap().join("out.zip");
        let estimate = estimate(&root, false).unwrap();
        assert_eq!(estimate.files, 2);
        let result = create_backup(&root, &dest, false, 0, &AtomicBool::new(false), &|_| {}).unwrap();
        assert_eq!(result.files, 2);
        let restored = root.parent().unwrap().join("restored");
        let outcome = restore_backup(&dest, &restored, &AtomicBool::new(false), &|_| {}).unwrap();
        assert_eq!(outcome.files, 2);
        assert!(restored.join("빈 폴더").is_dir());
        assert!(restored.join("Projects/2026/drafts").is_dir());
        assert!(restored.join(".iwae/index").is_dir(), "empty folders inside .iwae come back too");
        assert!(!restored.join(".iwae/cache").exists(), "rebuildable cache folders are left out");
        let _ = fs::remove_dir_all(root.parent().unwrap());
    }

    #[test]
    fn dos_device_names_are_skipped_on_restore_instead_of_written_to_the_device() {
        let out = temp_dir("devices");
        let archive = out.join("b.zip");
        write_zip(
            &archive,
            &[
                ("V/.iwae/index.json", "{}"),
                ("V/nul", "x"),
                ("V/NUL.txt", "x"),
                ("V/notes/Con.md", "x"),
                ("V/aux .md", "x"),
                ("V/COM1", "x"),
                ("V/lpt9.log", "x"),
                ("V/com0.md", "kept"),
                ("V/null.md", "kept"),
                ("V/console.md", "kept"),
            ],
        );
        let restored = out.join("r");
        let result = restore_backup(&archive, &restored, &AtomicBool::new(false), &|_| {}).unwrap();
        assert_eq!(result.skipped, vec!["nul", "NUL.txt", "notes/Con.md", "aux .md", "COM1", "lpt9.log"]);
        assert_eq!(result.files, 4); // index.json, com0.md, null.md, console.md
        assert!(restored.join("com0.md").is_file() && restored.join("null.md").is_file());
        let _ = fs::remove_dir_all(out);
    }
}
