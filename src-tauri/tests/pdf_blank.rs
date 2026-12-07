//! 빈 PDF 만들기와 쪽 편집의 빈 쪽 끼워 넣기. PDFium 이 실제로 만든 결과를 다시 열어 확인한다.

mod common;

use app_lib::pdf::{BlankPage, PageEditOp, PdfThread};
use common::{fixture_dir, pdfium_present, write_two_page_pdf};

fn fresh(name: &str) -> std::path::PathBuf {
    let path = fixture_dir().join(name);
    let _ = std::fs::remove_file(&path);
    path
}

#[test]
fn a_blank_pdf_has_the_asked_size_and_page_count() {
    if !pdfium_present() {
        return;
    }
    let pdf = PdfThread::shared();
    let path = fresh("blank-a4-3.pdf");
    pdf.create_blank_blocking(path.clone(), 595.28, 841.89, 3).expect("만들기");
    let meta = pdf.open_blocking(path).expect("열기");
    assert_eq!(meta.page_count, 3);
    assert!(meta.blank && !meta.has_text, "빈 쪽만 있는 문서는 blank 로 알려 OCR 을 권하지 않게 한다");
    for (width, height) in &meta.page_sizes {
        assert!((width - 595.28).abs() < 0.05 && (height - 841.89).abs() < 0.05, "{width}x{height}");
    }
}

#[test]
fn two_blank_pdfs_of_the_same_size_are_not_identical() {
    if !pdfium_present() {
        return;
    }
    let pdf = PdfThread::shared();
    let first = fresh("blank-same-1.pdf");
    let second = fresh("blank-same-2.pdf");
    pdf.create_blank_blocking(first.clone(), 595.0, 842.0, 1).expect("첫 파일");
    pdf.create_blank_blocking(second.clone(), 595.0, 842.0, 1).expect("둘째 파일");
    assert_ne!(std::fs::read(&first).unwrap(), std::fs::read(&second).unwrap(), "라이브러리가 SHA-256 으로 합치므로 달라야 한다");
    let a = pdf.open_blocking(first).expect("첫 파일 열기");
    let b = pdf.open_blocking(second).expect("둘째 파일 열기");
    assert_ne!(a.sha256, b.sha256);
}

#[test]
fn a_blank_pdf_never_overwrites_and_rejects_bad_sizes() {
    if !pdfium_present() {
        return;
    }
    let pdf = PdfThread::shared();
    let path = fresh("blank-exists.pdf");
    std::fs::write(&path, b"keep me").unwrap();
    assert!(pdf.create_blank_blocking(path.clone(), 595.0, 842.0, 1).is_err());
    assert_eq!(std::fs::read(&path).unwrap(), b"keep me");
    let other = fresh("blank-bad.pdf");
    assert!(pdf.create_blank_blocking(other.clone(), 0.0, 842.0, 1).is_err());
    assert!(pdf.create_blank_blocking(other.clone(), 595.0, f32::NAN, 1).is_err());
    assert!(pdf.create_blank_blocking(other.clone(), 595.0, 842.0, 0).is_err());
    assert!(pdf.create_blank_blocking(other.clone(), 595.0, 842.0, 100_000).is_err());
    assert!(!other.exists());
}

#[test]
fn a_page_edit_can_insert_a_blank_page_of_a_given_size() {
    if !pdfium_present() {
        return;
    }
    let pdf = PdfThread::shared();
    let path = fresh("blank-edit-host.pdf");
    std::fs::copy(write_two_page_pdf("blank-edit-source.pdf"), &path).unwrap();
    let meta = pdf.open_blocking(path.clone()).expect("열기");
    let plan = vec![
        PageEditOp { source: None, page: 0, rotate: 0, blank: None },
        PageEditOp { source: None, page: 0, rotate: 0, blank: Some(BlankPage { width: 300.0, height: 500.0 }) },
        PageEditOp { source: None, page: 1, rotate: 0, blank: None },
    ];
    let edited = pdf.edit_pages_blocking(meta.doc_id, path, fresh("blank-edit-host.backup.pdf"), plan).expect("편집");
    assert_eq!(edited.page_count, 3);
    assert_eq!(edited.page_sizes[0], (612.0, 792.0));
    assert!((edited.page_sizes[1].0 - 300.0).abs() < 0.05 && (edited.page_sizes[1].1 - 500.0).abs() < 0.05);
    assert_eq!(edited.page_sizes[2], (200.0, 400.0));
}
