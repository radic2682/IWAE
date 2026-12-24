//! MCP 도구: 쪽 그림(page_image).
//!
//! - page_image 는 PDFium 으로 쪽(또는 그 안 네모)을 PNG 로 그려 MCP 그림 내용으로 준다.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::pdf::{CropRect, PdfThread};

/// MCP 결과를 글이 아닌 내용(그림 등)으로 돌려줄 때 쓰는 열쇠. rpc 가 알아본다
pub const CONTENT_KEY: &str = "__mcp_content";

pub fn tool_schemas() -> Vec<Value> {
    vec![
        json!({"name": "page_image", "description": "Use when read_page flattens something you need to see (figures, diagrams, tables, layout) or before boxing a region: renders one PDF page, or a box on it, as a PNG. Do not use it to read plain text (read_page is cheaper). Returns an image plus {points_per_pixel, origin_points, page_size_points}: points = pixels x points_per_pixel, origin top-left; pass the same rect to memo_add kind:'region', and confirm the box with page_image + that rect first. 쪽을 그림으로.",
            "inputSchema": {"type": "object", "properties": {
                "doc_id": {"type": "string"},
                "page": {"type": "integer", "minimum": 1, "description": "1-based page"},
                "width": {"type": "integer", "minimum": 400, "maximum": 2400, "description": "Image width in pixels for the whole page (default 1400)"},
                "rect": {"type": "object", "properties": {"x": {"type": "number"}, "y": {"type": "number"}, "w": {"type": "number"}, "h": {"type": "number"}},
                    "description": "Optional box in PDF points, origin top-left (e.g. a table or figure). Rendered at 2 pixels per point. Use it to check a region before memo_add."}
            }, "required": ["doc_id", "page"]}}),
    ]
}

pub fn call(root: Option<PathBuf>, name: &str, args: &Value) -> Option<Result<Value, String>> {
    if name != "page_image" {
        return None;
    }
    let Some(root) = root else { return Some(Err("IWAE 에 열린 Vault 가 없습니다.".into())) };
    Some(page_image(&root, args))
}

fn str_arg<'a>(args: &'a Value, name: &str) -> Option<&'a str> {
    args.get(name).and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty())
}

fn page_arg(args: &Value) -> Result<i64, String> {
    args.get("page").and_then(Value::as_i64).filter(|page| *page >= 1).ok_or_else(|| "page(1부터)가 필요합니다.".to_string())
}

/// library.json 에서 문서 파일 경로를 찾는다
fn document_path(root: &Path, doc_id: &str) -> Result<PathBuf, String> {
    let text = std::fs::read_to_string(root.join(".iwae").join("library.json")).map_err(|err| format!("문서 목록을 읽지 못했습니다: {err}"))?;
    let value: Value = serde_json::from_str(&text).map_err(|err| format!("문서 목록이 깨졌습니다: {err}"))?;
    // documents 는 docId 를 열쇠로 한 객체다(예전 형식은 배열)
    let entry = match value.get("documents") {
        Some(Value::Object(map)) => map.get(doc_id).or_else(|| map.values().find(|entry| entry.get("docId").and_then(Value::as_str) == Some(doc_id))),
        Some(Value::Array(list)) => list.iter().find(|entry| entry.get("docId").and_then(Value::as_str) == Some(doc_id)),
        _ => None,
    }
    .ok_or_else(|| format!("doc_id {doc_id} 인 PDF 가 없습니다. list_documents 로 확인하세요."))?;
    let path = entry.get("path").and_then(Value::as_str).ok_or("문서 경로가 없습니다.")?;
    let path = PathBuf::from(path);
    if !path.is_absolute() {
        return Ok(root.join(path));
    }
    // Vault 에 복사해 둔 PDF 는 지금 Vault 자리의 파일을 읽는다(폴더를 옮기거나 복사했으면 적힌 절대 경로는 옛 자리다)
    let policy = entry.get("attachmentPolicy");
    let copied = policy.and_then(|policy| policy.get("kind")).and_then(Value::as_str).is_some_and(|kind| kind != "reference");
    let folder = entry.get("folderPath").or_else(|| policy.and_then(|policy| policy.get("folderPath"))).and_then(Value::as_str).unwrap_or("");
    let folder: PathBuf = folder.split(['/', '\\']).filter(|part| !part.is_empty() && *part != "." && *part != "..").collect();
    if let (true, Some(name)) = (copied, path.file_name()) {
        let relative = folder.join(name);
        let here = root.join(&relative);
        if path.ends_with(&relative) && here.is_file() {
            return Ok(here);
        }
    }
    Ok(path)
}

/// 1부터 세는 쪽 번호 → 0부터 세는 인덱스. 아주 큰 값이 i32 로 넘쳐 엉뚱한 쪽이 되지 않게 검사한다
fn page_index(page: i64, page_count: i32) -> Result<i32, String> {
    i32::try_from(page - 1)
        .ok()
        .filter(|index| (0..page_count).contains(index))
        .ok_or_else(|| format!("쪽 번호가 범위를 벗어났습니다(1–{page_count})."))
}

/** rect 는 객체만 받는다. 다른 모양을 말없이 버리면 쪽 전체가 나온다 */
fn rect_arg(args: &Value) -> Result<Option<&Value>, String> {
    match args.get("rect") {
        None | Some(Value::Null) => Ok(None),
        Some(rect @ Value::Object(_)) => Ok(Some(rect)),
        Some(_) => Err("rect 는 {x, y, w, h} 객체여야 합니다(배열·글자는 받지 않습니다). rect must be an object {x, y, w, h}.".into()),
    }
}

fn page_image(root: &Path, args: &Value) -> Result<Value, String> {
    let doc_id = str_arg(args, "doc_id").ok_or("doc_id 가 필요합니다.")?;
    let page = page_arg(args)?;
    let pdf = PdfThread::shared();
    let meta = pdf.open_with_id_blocking(document_path(root, doc_id)?, Some(doc_id.to_string()))?;
    let index = page_index(page, meta.page_count)?;
    let (page_width, page_height) = meta.page_sizes.get(index as usize).copied().ok_or("쪽 크기를 알 수 없습니다.")?;
    // 그림 픽셀 → PDF points 배율(영역 메모의 rect 를 그림에서 읽을 때 쓴다)
    let points_per_pixel: f32;
    let mut origin = (0.0f32, 0.0f32);
    let png = if let Some(rect) = rect_arg(args)? {
        let number = |key: &str| rect.get(key).and_then(Value::as_f64).map(|value| value as f32);
        let (Some(x), Some(y), Some(w), Some(h)) = (number("x"), number("y"), number("w"), number("h")) else {
            return Err("rect 에는 x, y, w, h(PDF points, 왼쪽 위 기준)가 필요합니다.".into());
        };
        // 쪽 밖으로 나간 부분은 잘라 낸다
        let x = x.clamp(0.0, page_width);
        let y = y.clamp(0.0, page_height);
        let crop = CropRect { x, y, w: w.min(page_width - x), h: h.min(page_height - y) };
        points_per_pixel = 1.0 / crate::pdf::CROP_PIXELS_PER_POINT;
        origin = (x, y);
        pdf.crop_blocking(meta.doc_id.clone(), index, crop).map_err(|err| err.to_string())?
    } else {
        let width = args.get("width").and_then(Value::as_u64).unwrap_or(1400).clamp(400, 2400) as u32;
        points_per_pixel = page_width / width as f32;
        pdf.render_raw_blocking(meta.doc_id.clone(), index, width, None)
            .and_then(|image| image.encode_png_fast())
            .map_err(|err| err.to_string())?
    };
    Ok(json!({ CONTENT_KEY: [
        {"type": "text", "text": json!({
            "doc_id": meta.doc_id, "title": meta.title, "page": page, "pages": meta.page_count,
            "page_size_points": [page_width, page_height],
            // 그림의 (px, py) 픽셀 = PDF points (origin_x + px × points_per_pixel, origin_y + py × points_per_pixel), 왼쪽 위 기준
            "points_per_pixel": (points_per_pixel * 10000.0).round() / 10000.0,
            "origin_points": [origin.0, origin.1],
        }).to_string()},
        {"type": "image", "mimeType": "image/png", "data": base64(&png)},
    ]}))
}

fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        out.push(TABLE[(n >> 18) as usize & 63] as char);
        out.push(TABLE[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { TABLE[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[n as usize & 63] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn huge_page_numbers_are_range_errors_not_wrapped_indexes() {
        assert_eq!(page_index(1, 3), Ok(0));
        assert_eq!(page_index(3, 3), Ok(2));
        assert!(page_index(4, 3).is_err());
        // 2^32 + 1 은 `as i32` 로는 0 번 쪽이 된다
        assert!(page_index(4_294_967_297, 3).is_err());
        assert!(page_index(i64::MAX, 3).is_err());
        assert!(page_index(0, 3).is_err());
    }

    #[test]
    fn a_copied_vault_reads_its_own_pdf_not_the_original() {
        let base = std::env::temp_dir().join(format!("iwae-page-tools-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let copy = base.join("copy");
        std::fs::create_dir_all(copy.join(".iwae")).unwrap();
        std::fs::create_dir_all(copy.join("papers")).unwrap();
        std::fs::write(copy.join("papers").join("a.pdf"), b"%PDF").unwrap();
        let original = base.join("original").join("papers").join("a.pdf");
        let outside = base.join("elsewhere").join("b.pdf");
        let library = serde_json::json!({ "documents": {
            "copied": { "docId": "copied", "path": original, "attachmentPolicy": { "kind": "copy-current", "folderPath": "papers" } },
            "linked": { "docId": "linked", "path": outside, "attachmentPolicy": { "kind": "reference" } },
        } });
        std::fs::write(copy.join(".iwae").join("library.json"), library.to_string()).unwrap();
        assert_eq!(document_path(&copy, "copied").unwrap(), copy.join("papers").join("a.pdf"));
        assert_eq!(document_path(&copy, "linked").unwrap(), outside);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn a_rect_that_is_not_an_object_is_an_error() {
        assert!(rect_arg(&serde_json::json!({"rect": [0, 0, 10, 10]})).unwrap_err().contains("rect"));
        assert!(rect_arg(&serde_json::json!({"rect": "0,0,10,10"})).is_err());
        assert_eq!(rect_arg(&serde_json::json!({})), Ok(None));
        assert!(rect_arg(&serde_json::json!({"rect": {"x": 1}})).unwrap().is_some());
    }

    #[test]
    fn base64_matches_known_values() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }
}

#[cfg(test)]
mod normalize_tests {
    use crate::mcp::rpc::normalize_args;
    use serde_json::json;

    #[test]
    fn common_argument_names_are_mapped_to_what_the_tool_takes() {
        assert_eq!(normalize_args("read_page", json!({"docId": "abc", "pageNumber": "3"})), json!({"doc_id": "abc", "page": 3}));
        assert_eq!(normalize_args("page_image", json!({"doc_key": "abc"})), json!({"doc_id": "abc"}));
        assert_eq!(normalize_args("read_pages", json!({"doc_id": "abc", "from": "2", "to": " 3 "})), json!({"doc_id": "abc", "from": 2, "to": 3}));
        assert_eq!(normalize_args("note_export_markdown", json!({"title": "T", "to": "file"}))["to"], json!("file"));
        assert_eq!(normalize_args("memo_delete", json!({"id": "h1"})), json!({"ids": ["h1"]}));
        let add = normalize_args("memo_add", json!({"docId": "abc", "page": 2, "fromText": "x", "text": "memo"}));
        assert_eq!(add, json!({"memos": [{"doc_id": "abc", "page": 2, "from_text": "x", "note": "memo"}]}));
        let update = normalize_args("memo_update", json!({"id": "h1", "note": ""}));
        assert_eq!(update, json!({"updates": [{"id": "h1", "note": ""}]}));
    }
}
