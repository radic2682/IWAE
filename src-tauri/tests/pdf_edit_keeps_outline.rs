//! 쪽 편집은 원본 문서를 고친다: 목차·문서 정보가 남아야 한다.

mod common;

use std::path::PathBuf;

use app_lib::pdf::{BlankPage, PageEditOp, PdfThread};
use common::{fixture_dir, pdfium_present, write_two_page_pdf};

/// 네 쪽 + 중간 쪽 묶음(MediaBox·Rotate·Resources 를 묶음에서 물려받는다) + 목차 4줄 + 문서 정보
fn write_book(name: &str) -> PathBuf {
    let text = |n: i32| {
        let body = format!("BT /F1 12 Tf 40 150 Td (PAGE-{n} enough words to be a text layer for this page) Tj ET /X1 Do");
        format!("<< /Length {} >>\nstream\n{}\nendstream", body.len(), body)
    };
    let mut objects: Vec<String> = vec![
        "<< /Type /Catalog /Pages 2 0 R /Outlines 10 0 R >>".into(),
        "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 4 >>".into(),
        "<< /Type /Pages /Parent 2 0 R /Kids [5 0 R 6 0 R] /Count 2 /MediaBox [0 0 300 400] /Resources << /Font << /F1 9 0 R >> /XObject << /X1 21 0 R >> >> >>".into(),
        "<< /Type /Pages /Parent 2 0 R /Kids [7 0 R 8 0 R] /Count 2 /MediaBox [0 0 500 200] /Rotate 90 /Resources << /Font << /F1 9 0 R >> /XObject << /X1 21 0 R >> >> >>".into(),
        "<< /Type /Page /Parent 3 0 R /Contents 15 0 R /Annots [20 0 R] >>".into(),
        "<< /Type /Page /Parent 3 0 R /Contents 16 0 R >>".into(),
        "<< /Type /Page /Parent 4 0 R /Contents 17 0 R >>".into(),
        "<< /Type /Page /Parent 4 0 R /Contents 18 0 R >>".into(),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".into(),
        "<< /Type /Outlines /First 11 0 R /Last 14 0 R /Count 4 >>".into(),
        "<< /Title (One) /Parent 10 0 R /Next 12 0 R /Dest [5 0 R /Fit] >>".into(),
        "<< /Title (Two) /Parent 10 0 R /Prev 11 0 R /Next 13 0 R /Dest [6 0 R /Fit] >>".into(),
        "<< /Title (Three) /Parent 10 0 R /Prev 12 0 R /Next 14 0 R /Dest [7 0 R /Fit] >>".into(),
        "<< /Title (Four) /Parent 10 0 R /Prev 13 0 R /Dest [8 0 R /Fit] >>".into(),
    ];
    for n in 1..=4 {
        objects.push(text(n));
    }
    objects.push("<< /Title (Kept Title) /Author (Kept Author) >>".into());
    objects.push("<< /Type /Annot /Subtype /Text /Rect [10 10 30 30] /Contents (sticky) >>".into());

    // 테스트마다 내용이 달라야 한다: 같은 바이트면 doc_id 가 같아 동시에 도는 테스트끼리 문서를 나눠 쓴다
    let form = "BT /F1 12 Tf 40 60 Td (INHERITED) Tj ET";
    objects.push(format!("<< /Type /XObject /Subtype /Form /BBox [0 0 500 500] /Resources << /Font << /F1 9 0 R >> >> /Length {} >>\nstream\n{}\nendstream", form.len(), form));
    let mut pdf = format!("%PDF-1.4\n%{name}\n");
    let mut offsets = Vec::new();
    for (index, body) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.push_str(&format!("{} 0 obj\n{}\nendobj\n", index + 1, body));
    }
    let xref_at = pdf.len();
    pdf.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1));
    for offset in &offsets {
        pdf.push_str(&format!("{offset:010} 00000 n \n"));
    }
    pdf.push_str(&format!("trailer\n<< /Size {} /Root 1 0 R /Info 19 0 R >>\nstartxref\n{}\n%%EOF\n", objects.len() + 1, xref_at));
    let mut pdf = pdf.into_bytes();
    // 요즘 PDF 처럼 xref 표 대신 xref 스트림으로 된 원본
    if name.starts_with("keep-xrefstream") {
        pdf.truncate(xref_at);
        let number = objects.len() + 1;
        let mut table = vec![0, 0, 0, 0, 0, 0xff, 0xff];
        for offset in offsets.iter().chain([&xref_at]) {
            table.push(1);
            table.extend_from_slice(&(*offset as u32).to_be_bytes());
            table.extend_from_slice(&[0, 0]);
        }
        pdf.extend_from_slice(format!("{number} 0 obj\n<< /Type /XRef /Size {} /W [1 4 2] /Root 1 0 R /Info 19 0 R /Length {} >>\nstream\n", number + 1, table.len()).as_bytes());
        pdf.extend_from_slice(&table);
        pdf.extend_from_slice(format!("\nendstream\nendobj\nstartxref\n{xref_at}\n%%EOF\n").as_bytes());
    }
    let path = fixture_dir().join(name);
    std::fs::write(&path, pdf).expect("픽스처 쓰기");
    path
}

fn own(page: i32) -> PageEditOp {
    PageEditOp { source: None, page, rotate: 0, blank: None }
}

struct Edited {
    sizes: Vec<(f32, f32)>,
    outline: Vec<(String, Option<i32>)>,
    texts: Vec<String>,
    bytes: Vec<u8>,
    annotations: Vec<i32>,
}

fn edit(name: &str, plan: Vec<PageEditOp>) -> Edited {
    let pdf = PdfThread::shared();
    let source = write_book(&format!("{name}.pdf"));
    let meta = pdf.open_blocking(source.clone()).expect("열기");
    let backup = fixture_dir().join("backups").join(format!("{name}.pdf"));
    let _ = std::fs::remove_file(&backup);
    let meta = pdf.edit_pages_blocking(meta.doc_id, source.clone(), backup, plan).expect("편집");
    let outline = pdf.outline_blocking(meta.doc_id.clone()).expect("목차").into_iter().map(|entry| (entry.title, entry.page)).collect();
    let texts = (0..meta.page_count)
        .map(|page| {
            let text = pdf.page_text_blocking(meta.doc_id.clone(), page).expect("글자").text;
            // 쪽 책의 쪽은 물려받은 XObject 의 글도 있어야 한다
            assert!(!text.contains("PAGE-") || text.contains("INHERITED"), "{page}쪽이 물려받던 자원을 잃었다: {text:?}");
            text.split_whitespace().find(|word| word.starts_with("PAGE-")).unwrap_or("").to_string()
        })
        .collect();
    let annotations = pdf.annotations_blocking(meta.doc_id.clone()).expect("주석").into_iter().map(|item| item.page).collect();
    Edited { sizes: meta.page_sizes, outline, texts, bytes: std::fs::read(&source).unwrap(), annotations }
}

fn entries(pages: [Option<i32>; 4]) -> Vec<(String, Option<i32>)> {
    ["One", "Two", "Three", "Four"].iter().zip(pages).map(|(title, page)| (title.to_string(), page)).collect()
}

fn contains(bytes: &[u8], needle: &str) -> bool {
    bytes.windows(needle.len()).any(|window| window == needle.as_bytes())
}

const TALL: (f32, f32) = (300.0, 400.0);
const TURNED: (f32, f32) = (200.0, 500.0);

#[test]
fn rotate_keeps_outline_and_info() {
    if !pdfium_present() {
        return;
    }
    let mut plan = vec![own(0), own(1), own(2), own(3)];
    plan[0].rotate = 90;
    let edited = edit("keep-rotate", plan);
    assert_eq!(edited.outline, entries([Some(0), Some(1), Some(2), Some(3)]));
    assert_eq!(edited.sizes, vec![(400.0, 300.0), TALL, TURNED, TURNED]);
    assert!(contains(&edited.bytes, "Kept Title") && contains(&edited.bytes, "Kept Author"));
    assert_eq!(edited.annotations, vec![0]);
}

#[test]
fn reorder_moves_outline_targets_with_their_pages() {
    if !pdfium_present() {
        return;
    }
    let edited = edit("keep-reorder", vec![own(3), own(0), own(2), own(1)]);
    assert_eq!(edited.texts, ["PAGE-4", "PAGE-1", "PAGE-3", "PAGE-2"]);
    assert_eq!(edited.outline, entries([Some(1), Some(3), Some(2), Some(0)]));
    assert_eq!(edited.sizes, vec![TURNED, TALL, TURNED, TALL]);
    assert_eq!(edited.annotations, vec![1]);
    assert!(contains(&edited.bytes, "Kept Title"));
}

#[test]
fn delete_keeps_the_other_entries_and_drops_the_page_content() {
    if !pdfium_present() {
        return;
    }
    let edited = edit("keep-delete", vec![own(0), own(2), own(3)]);
    assert_eq!(edited.texts, ["PAGE-1", "PAGE-3", "PAGE-4"]);
    assert_eq!(edited.outline, entries([Some(0), None, Some(1), Some(2)]));
    assert_eq!(edited.sizes, vec![TALL, TURNED, TURNED]);
    // 지운 쪽의 글은 파일에 남지 않는다
    assert!(!contains(&edited.bytes, "(PAGE-2 "), "지운 쪽 내용이 파일에 남았다");
}

#[test]
fn append_blank_import_and_duplicate_keep_outline() {
    if !pdfium_present() {
        return;
    }
    let other = write_two_page_pdf("keep-append-other.pdf");
    let plan = vec![
        own(0),
        PageEditOp { source: None, page: 0, rotate: 90, blank: Some(BlankPage { width: 100.0, height: 120.0 }) },
        own(1),
        PageEditOp { source: Some(other.display().to_string()), page: 1, rotate: 0, blank: None },
        own(2),
        own(3),
        own(0),
    ];
    let edited = edit("keep-append", plan);
    assert_eq!(edited.outline, entries([Some(0), Some(2), Some(4), Some(5)]));
    assert_eq!(edited.sizes, vec![TALL, (120.0, 100.0), TALL, (200.0, 400.0), TURNED, TURNED, TALL]);
    assert_eq!(edited.texts, ["PAGE-1", "", "PAGE-2", "", "PAGE-3", "PAGE-4", "PAGE-1"]);
    assert!(contains(&edited.bytes, "Kept Author"));
}

#[test]
fn an_xref_stream_original_keeps_its_outline_too() {
    if !pdfium_present() {
        return;
    }
    let edited = edit("keep-xrefstream", vec![own(3), own(0), own(1), own(2)]);
    assert_eq!(edited.outline, entries([Some(1), Some(2), Some(3), Some(0)]));
    assert_eq!(edited.sizes, vec![TURNED, TALL, TALL, TURNED]);
}

/// 가린 쪽은 그림으로 갈아 끼운 새 쪽이다: 그 쪽을 가리키던 목차가 이어져야 하고, 가린 글은 파일에 남으면 안 된다
#[test]
fn a_redacted_copy_keeps_the_outline_and_drops_the_hidden_text() {
    if !pdfium_present() {
        return;
    }
    use app_lib::pdf::{LinkRect, Redaction, ToolOp, ToolTarget};
    let pdf = PdfThread::shared();
    for name in ["keep-redact", "keep-xrefstream-redact"] {
        let meta = pdf.open_blocking(write_book(&format!("{name}.pdf"))).expect("열기");
        let sizes = meta.page_sizes.clone();
        let path = fixture_dir().join(format!("{name}-out.pdf"));
        let _ = std::fs::remove_file(&path);
        let hide = |page: i32| Redaction { page, rect: LinkRect { x: 0.0, y: 0.0, w: 60.0, h: 60.0 } };
        let op = ToolOp::Flatten { highlights: vec![], overlays: vec![], notes: vec![], redactions: vec![hide(1), hide(2), hide(2)] };
        let result = pdf.tool_blocking(meta.doc_id, op, ToolTarget::NewFile { path: path.clone() }).expect("가린 사본");
        assert_eq!(result.report.rasterized, 2);

        let copy = pdf.open_blocking(path.clone()).expect("사본 열기");
        assert_eq!(copy.page_sizes, sizes, "{name}");
        let outline: Vec<_> = pdf.outline_blocking(copy.doc_id.clone()).expect("목차").into_iter().map(|entry| (entry.title, entry.page)).collect();
        assert_eq!(outline, entries([Some(0), Some(1), Some(2), Some(3)]), "{name}");
        for page in 0..4 {
            let text = pdf.page_text_blocking(copy.doc_id.clone(), page).expect("글자").text;
            assert_eq!(text.contains("PAGE-"), page == 0 || page == 3, "{name} {page}: {text:?}");
        }
        let inside = inflated(&std::fs::read(&path).unwrap());
        assert!(contains(&inside, "PAGE-1") && contains(&inside, "PAGE-4"), "{name}: 남은 쪽의 글은 보여야 한다");
        assert!(!contains(&inside, "PAGE-2") && !contains(&inside, "PAGE-3"), "{name}: 가린 글이 파일에 남았다");
    }
}

/// 파일 바이트와, 그 안의 스트림을 모두 푼 바이트를 이어 붙인 것
fn inflated(bytes: &[u8]) -> Vec<u8> {
    use std::io::Read;
    let mut out = bytes.to_vec();
    for at in 0..bytes.len().saturating_sub(9) {
        let rest = &bytes[at..];
        if rest.starts_with(b"stream\r\n") || rest.starts_with(b"stream\n") {
            let start = if rest[6] == b'\r' { 8 } else { 7 };
            // 스트림 뒤에 남는 바이트는 풀기가 끝난 자리에서 버려진다
            let _ = flate2::read::ZlibDecoder::new(&rest[start..]).read_to_end(&mut out);
        }
    }
    out
}
