//! Vault 밖 PDF(탐색기에서 연 것)를 편집할 때 쓰는 자리.
//!
//! - 덮어쓰기 전 원본은 Vault 가 아니라 이 PC 의 앱 폴더(`<앱 로컬 데이터>/pdf-edits`)에 남긴다.
//!   Vault 는 동기화·공유될 수 있어서 밖의 파일 사본을 거기 둘 수 없다.
//! - 새 파일(복사본·추출·내보내기)은 원본 옆에 쓴다. 원본이 든 폴더 전체를 열지 않고, 이번에 쓸 그 파일 한 개만 범위에 넣는다.
//!   웹뷰가 이름을 정해 주는 대신 여기서 안 겹치는 이름을 고른다.
//! 두 커맨드 모두 원본이 이미 범위 안(사용자가 연 파일)일 때만 답한다.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_fs::FsExt;

/// 덮기 전 원본을 모아 두는 앱 폴더 이름
pub const BACKUP_DIR: &str = "pdf-edits";

/// 새 파일에 허락하는 확장자(PDF 도구 결과와 본문 Markdown)
const OUTPUT_EXTENSIONS: [&str; 2] = ["pdf", "md"];

fn is_pdf(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
}

/// 폴더·파일 이름 한 칸으로 쓸 수 있는가: 비지 않고, 경로 구분자·`..`·제어 문자·Windows 에서 못 쓰는 글자가 없다
pub fn is_single_name(name: &str) -> bool {
    let trimmed = name.trim();
    !trimmed.is_empty()
        && trimmed == name
        && trimmed != "."
        && trimmed != ".."
        && !trimmed.ends_with('.')
        && !trimmed.chars().any(|ch| ch.is_control() || matches!(ch, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
}

/// `dir/stem.ext`, 있으면 `dir/stem (2).ext`, `stem (3).ext` … 로 아직 없는 첫 이름
pub fn unique_sibling(dir: &Path, stem: &str, ext: &str, taken: &dyn Fn(&Path) -> bool) -> PathBuf {
    let first = dir.join(format!("{stem}.{ext}"));
    if !taken(&first) {
        return first;
    }
    let mut n = 2u32;
    loop {
        let candidate = dir.join(format!("{stem} ({n}).{ext}"));
        if !taken(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

/// 원본 옆에 쓸 새 파일의 경로를 정한다(`subfolder` 가 있으면 원본 옆 그 폴더 안).
fn sibling_target(source: &Path, subfolder: Option<&str>, stem: &str, ext: &str, taken: &dyn Fn(&Path) -> bool) -> Result<PathBuf, String> {
    if !is_pdf(source) {
        return Err(tr!("PDF 파일이 아닙니다: {}", "Not a PDF file: {}", source.display()));
    }
    if !OUTPUT_EXTENSIONS.contains(&ext) {
        return Err(tr!("쓸 수 없는 파일 형식입니다: {ext}", "This file type cannot be written: {ext}"));
    }
    if !is_single_name(stem) || subfolder.is_some_and(|name| !is_single_name(name)) {
        return Err(tr!("파일 이름이 올바르지 않습니다.", "The file name is not valid."));
    }
    let Some(parent) = source.parent() else {
        return Err(tr!("원본이 든 폴더를 찾지 못했습니다: {}", "Could not find the folder of the original: {}", source.display()));
    };
    let folder = match subfolder {
        Some(name) => parent.join(name),
        None => parent.to_path_buf(),
    };
    Ok(unique_sibling(&folder, stem, ext, taken))
}

/// 덮기 전 원본을 둘 앱 폴더. 폴더를 만들고 fs 범위에 넣는다(앱이 만든 폴더라 한 번만 열면 된다).
#[tauri::command]
pub fn outside_backup_dir<R: Runtime>(app: AppHandle<R>, source: String) -> Result<String, String> {
    crate::fs_scope::ensure_allowed(&app, &source)?;
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|err| tr!("앱 기록 폴더를 찾지 못했습니다: {err}", "Could not find the app history folder: {err}"))?
        .join(BACKUP_DIR);
    std::fs::create_dir_all(&dir).map_err(|err| tr!("앱 기록 폴더를 만들지 못했습니다: {err}", "Could not create the app history folder: {err}"))?;
    app.fs_scope()
        .allow_directory(&dir, true)
        .map_err(|err| tr!("앱 기록 폴더를 열지 못했습니다: {err}", "Could not open the app history folder: {err}"))?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Vault 밖 PDF `source` 옆에 쓸 새 파일의 경로. 겹치지 않는 이름을 고르고 그 파일 하나만 fs 범위에 넣는다.
/// 폴더 안 하위 폴더(`subfolder`)는 만들지 않는다(쓸 때 도구가 만든다).
#[tauri::command]
pub fn outside_sibling_path<R: Runtime>(
    app: AppHandle<R>,
    source: String,
    subfolder: Option<String>,
    stem: String,
    ext: String,
) -> Result<String, String> {
    crate::fs_scope::ensure_allowed(&app, &source)?;
    let target = sibling_target(Path::new(&source), subfolder.as_deref(), &stem, &ext, &|path| path.exists())?;
    app.fs_scope()
        .allow_file(&target)
        .map_err(|err| tr!("새 파일의 자리를 열지 못했습니다: {err}", "Could not allow the new file location: {err}"))?;
    let shown = target.to_string_lossy().into_owned();
    crate::open_files::scope_log::record(&app, std::slice::from_ref(&shown));
    Ok(shown)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn single_names_reject_separators_dots_and_reserved_characters() {
        for ok in ["보고서 (압축)", "a.b", "chapter 1"] {
            assert!(is_single_name(ok), "{ok}");
        }
        for bad in ["", " ", ".", "..", "a/b", "a\\b", "..\\x", "a:b", "a*", "a?", "x.", " x", "x ", "a\u{0}b", "a|b"] {
            assert!(!is_single_name(bad), "{bad:?}");
        }
    }

    #[test]
    fn unique_sibling_numbers_from_two() {
        let dir = Path::new("D:/papers");
        let taken: Vec<PathBuf> = vec![dir.join("a.pdf"), dir.join("a (2).pdf")];
        let busy = |path: &Path| taken.iter().any(|item| item == path);
        assert_eq!(unique_sibling(dir, "b", "pdf", &busy), dir.join("b.pdf"));
        assert_eq!(unique_sibling(dir, "a", "pdf", &busy), dir.join("a (3).pdf"));
        assert_eq!(unique_sibling(dir, "a", "md", &busy), dir.join("a.md"));
    }

    #[test]
    fn sibling_target_stays_next_to_the_original_or_one_folder_below() {
        let source = Path::new("D:/papers/spec.pdf");
        let free = |_: &Path| false;
        assert_eq!(sibling_target(source, None, "spec (압축)", "pdf", &free).unwrap(), Path::new("D:/papers").join("spec (압축).pdf"));
        assert_eq!(
            sibling_target(source, Some("spec 나눔"), "ch1", "pdf", &free).unwrap(),
            Path::new("D:/papers").join("spec 나눔").join("ch1.pdf")
        );
        assert_eq!(sibling_target(source, None, "spec", "md", &free).unwrap(), Path::new("D:/papers").join("spec.md"));
    }

    #[test]
    fn sibling_target_refuses_escapes_other_types_and_non_pdf_sources() {
        let source = Path::new("D:/papers/spec.pdf");
        let free = |_: &Path| false;
        assert!(sibling_target(source, None, "..", "pdf", &free).is_err());
        assert!(sibling_target(source, None, "a/b", "pdf", &free).is_err());
        assert!(sibling_target(source, Some("../x"), "a", "pdf", &free).is_err());
        assert!(sibling_target(source, Some("a/b"), "a", "pdf", &free).is_err());
        assert!(sibling_target(source, None, "a", "exe", &free).is_err());
        assert!(sibling_target(source, None, "a", "html", &free).is_err());
        assert!(sibling_target(Path::new("D:/papers/notes.txt"), None, "a", "pdf", &free).is_err());
        assert!(sibling_target(Path::new("spec.pdf"), None, "a", "pdf", &free).is_ok(), "상대 경로는 ensure_allowed 가 이미 걸러 낸다");
    }
}
