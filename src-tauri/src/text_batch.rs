//! Vault 를 열 때 검색용 글을 한꺼번에 읽는다.
//!
//! 예전에는 프런트가 파일마다 존재 확인·크기·읽기를 따로 불러, 문서가 1,500개면 호출이 6,000번 넘게 몰려
//! 그동안 PDF 그리기와 노트 읽기가 몇 초씩 밀렸다. 여기서는 한 번에 여러 파일을 작업 스레드에서 읽는다.

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::document_text::decode_document_bytes;

/// 한 번의 답에 담을 바이트 한도. 넘으면 거기까지만 돌려주고, 프런트가 나머지를 다시 부른다
const MAX_BATCH_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextRequest {
    /// Vault 상대 경로('/' 로 나눈다)
    path: String,
    max_bytes: u64,
}

fn read_text(file: &Path, max_bytes: u64) -> Option<(String, u64)> {
    let size = fs::metadata(file).map_or(0, |info| info.len());
    if size > max_bytes {
        return None;
    }
    let mut bytes = Vec::with_capacity(size as usize);
    // 크기를 알 수 없거나 본 뒤에 파일이 자라도 한도 이상 읽지 않는다
    fs::File::open(file)
        .ok()?
        .take(max_bytes + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    let read = bytes.len() as u64;
    (read <= max_bytes).then(|| (decode_document_bytes(&bytes), read))
}

/// 앞에서부터 읽는다. 읽지 못한 파일은 None. 한도에 닿으면 요청보다 짧은 목록(적어도 하나)을 돌려준다
fn read_batch(files: &[(Option<PathBuf>, u64)], batch_bytes: u64) -> Vec<Option<String>> {
    let mut out = Vec::with_capacity(files.len());
    let mut total = 0;
    for (file, max_bytes) in files {
        let read = file.as_deref().and_then(|file| read_text(file, *max_bytes));
        total += read.as_ref().map_or(0, |(_, bytes)| *bytes);
        out.push(read.map(|(text, _)| text));
        if total >= batch_bytes {
            break;
        }
    }
    out
}

#[tauri::command]
pub async fn read_vault_texts(
    app: tauri::AppHandle,
    root: String,
    files: Vec<TextRequest>,
) -> Result<Vec<Option<String>>, String> {
    crate::fs_scope::ensure_allowed(&app, &root)?;
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(root);
        let files: Vec<_> = files
            .into_iter()
            .map(|request| {
                let file = root.join(request.path);
                // 범위 밖이거나 '..' 가 든 경로는 그 파일만 건너뛴다
                let allowed = file.starts_with(&root)
                    && crate::fs_scope::ensure_allowed(&app, &file).is_ok();
                (allowed.then_some(file), request.max_bytes)
            })
            .collect();
        read_batch(&files, MAX_BATCH_BYTES)
    })
    .await
    .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_in_order_and_stops_at_the_batch_limit() {
        let dir = std::env::temp_dir().join(format!("iwae-text-batch-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.md"), "가나다").unwrap();
        // CP949 로 저장한 글도 푼다
        fs::write(dir.join("b.txt"), [0xb0, 0xa1, 0xb3, 0xaa]).unwrap();
        fs::write(dir.join("big.log"), vec![b'x'; 100]).unwrap();
        let file = |name: &str, max: u64| (Some(dir.join(name)), max);

        let all = [
            file("a.md", 100),
            file("missing.md", 100),
            (None, 100),
            file("big.log", 99),
            file("b.txt", 4),
        ];
        assert_eq!(
            read_batch(&all, 1000),
            vec![Some("가나다".to_string()), None, None, None, Some("가나".to_string())]
        );
        // 첫 파일이 한도를 넘겨도 하나는 돌려준다(프런트가 끝없이 다시 부르지 않게)
        assert_eq!(read_batch(&all, 1).len(), 1);
        fs::remove_dir_all(&dir).unwrap();
    }
}
