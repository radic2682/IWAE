//! 열기 암호가 걸린 PDF 의 암호를 이 PC 에 저장한다. 암호는 OS 자격 증명 저장소(Windows 자격 증명 관리자·
//! macOS 키체인·Secret Service)에 파일 내용 SHA-256 별로 둔다. keyring 은 목록을 못 주므로 암호가 아닌
//! 키(해시)와 저장 시각만 앱 데이터 폴더의 작은 색인 파일에 따로 적는다(개수 표시·모두 지우기용).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Manager;

const KEYRING_SERVICE: &str = "IWAE";
const INDEX_FILE: &str = "pdf-passwords.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IndexEntry {
    pub key: String,
    pub saved_at: u64,
}

/// 색인 글을 읽는다. 없거나 깨졌으면 빈 목록
pub fn parse_index(text: &str) -> Vec<IndexEntry> {
    serde_json::from_str(text).unwrap_or_default()
}

pub fn serialize_index(entries: &[IndexEntry]) -> String {
    serde_json::to_string_pretty(entries).unwrap_or_else(|_| "[]".to_string())
}

/// 같은 키가 있으면 시각만 갱신한다
pub fn with_entry(mut entries: Vec<IndexEntry>, key: &str, saved_at: u64) -> Vec<IndexEntry> {
    match entries.iter_mut().find(|entry| entry.key == key) {
        Some(entry) => entry.saved_at = saved_at,
        None => entries.push(IndexEntry { key: key.to_string(), saved_at }),
    }
    entries
}

pub fn without_entry(mut entries: Vec<IndexEntry>, key: &str) -> Vec<IndexEntry> {
    entries.retain(|entry| entry.key != key);
    entries
}

fn index_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| tr!("앱 데이터 폴더를 찾지 못했습니다: {error}", "Couldn't find the app data folder: {error}"))?;
    Ok(dir.join(INDEX_FILE))
}

fn read_index(path: &Path) -> Vec<IndexEntry> {
    std::fs::read_to_string(path).map(|text| parse_index(&text)).unwrap_or_default()
}

fn write_index(path: &Path, entries: &[IndexEntry]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| tr!("저장 폴더를 만들지 못했습니다: {error}", "Couldn't create the folder: {error}"))?;
    }
    std::fs::write(path, serialize_index(entries)).map_err(|error| tr!("저장 목록을 쓰지 못했습니다: {error}", "Couldn't write the saved list: {error}"))
}

fn entry_for_key(key: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, &format!("pdf-password-{key}"))
        .map_err(|error| tr!("자격 증명 저장소를 열지 못했습니다: {error}", "Couldn't open the credential store: {error}"))
}

fn file_key(app: &tauri::AppHandle, path: &str) -> Result<String, String> {
    crate::fs_scope::ensure_allowed(app, path)?;
    Ok(crate::pdf::file_identity(Path::new(path))?.sha256)
}

fn delete_secret(key: &str) -> Result<(), String> {
    match entry_for_key(key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(tr!("저장한 암호를 지우지 못했습니다: {error}", "Couldn't delete the saved password: {error}")),
    }
}

/// 파일 내용 해시로 OS 저장소에서 암호를 찾는다(묻지 않는 자리에서 쓴다: 라이브러리 문서를 저절로 열 때). 없거나 못 읽으면 None
pub fn saved_password_for_key(key: &str) -> Option<String> {
    entry_for_key(key).ok()?.get_password().ok()
}

/// 이 PDF(내용 기준)에 저장한 암호. 없으면 None
#[tauri::command]
pub async fn pdf_saved_password(app: tauri::AppHandle, path: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let key = file_key(&app, &path)?;
        match entry_for_key(&key)?.get_password() {
            Ok(password) => Ok(Some(password)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(tr!("저장한 암호를 읽지 못했습니다: {error}", "Couldn't read the saved password: {error}")),
        }
    })
    .await
    .map_err(|error| tr!("암호 작업이 중단되었습니다: {error}", "Password task was interrupted: {error}"))?
}

#[tauri::command]
pub async fn pdf_remember_password(app: tauri::AppHandle, path: String, password: String) -> Result<(), String> {
    if password.is_empty() {
        return Ok(());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let key = file_key(&app, &path)?;
        entry_for_key(&key)?
            .set_password(&password)
            .map_err(|error| tr!("암호를 저장하지 못했습니다: {error}", "Couldn't save the password: {error}"))?;
        let index = index_path(&app)?;
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        write_index(&index, &with_entry(read_index(&index), &key, now))
    })
    .await
    .map_err(|error| tr!("암호 작업이 중단되었습니다: {error}", "Password task was interrupted: {error}"))?
}

/// 저장한 암호 하나를 지운다(저장해 둔 암호가 틀렸을 때)
#[tauri::command]
pub async fn pdf_forget_password(app: tauri::AppHandle, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let key = file_key(&app, &path)?;
        delete_secret(&key)?;
        let index = index_path(&app)?;
        write_index(&index, &without_entry(read_index(&index), &key))
    })
    .await
    .map_err(|error| tr!("암호 작업이 중단되었습니다: {error}", "Password task was interrupted: {error}"))?
}

#[tauri::command]
pub fn pdf_saved_password_count(app: tauri::AppHandle) -> Result<u32, String> {
    Ok(read_index(&index_path(&app)?).len() as u32)
}

#[tauri::command]
pub async fn pdf_forget_all_passwords(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let index = index_path(&app)?;
        let mut left = Vec::new();
        let mut first_error = None;
        for entry in read_index(&index) {
            if let Err(error) = delete_secret(&entry.key) {
                first_error.get_or_insert(error);
                left.push(entry);
            }
        }
        write_index(&index, &left)?;
        first_error.map_or(Ok(()), Err)
    })
    .await
    .map_err(|error| tr!("암호 작업이 중단되었습니다: {error}", "Password task was interrupted: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn broken_or_missing_index_is_empty() {
        assert!(parse_index("").is_empty());
        assert!(parse_index("not json").is_empty());
    }

    #[test]
    fn index_round_trips() {
        let entries = with_entry(with_entry(Vec::new(), "aa", 1), "bb", 2);
        assert_eq!(parse_index(&serialize_index(&entries)), entries);
    }

    #[test]
    fn adding_same_key_updates_time_only() {
        let entries = with_entry(with_entry(Vec::new(), "aa", 1), "aa", 9);
        assert_eq!(entries, vec![IndexEntry { key: "aa".into(), saved_at: 9 }]);
    }

    #[test]
    fn removing_drops_only_that_key() {
        let entries = with_entry(with_entry(Vec::new(), "aa", 1), "bb", 2);
        let left = without_entry(entries, "aa");
        assert_eq!(left, vec![IndexEntry { key: "bb".into(), saved_at: 2 }]);
        assert!(without_entry(left, "zz").len() == 1);
    }
}
