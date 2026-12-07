//! 라이브러리에 등록된 문서는 열려 있지 않아도 렌더·글자 읽기가 된다(노트만 열었을 때 발췌 이미지가 비지 않게).
//!
//! 스레드는 프로세스에 하나라 등록 목록도 이 테스트 파일 안에서 공유된다 — 테스트마다 doc_id 를 따로 쓴다.

mod common;

use std::fs;
use std::time::{Duration, SystemTime};

use app_lib::pdf::{PdfRenderError, PdfThread};
use common::{pdfium_present, write_two_page_pdf};

const PNG_MAGIC: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];

/// 이 파일의 테스트는 같은 스레드의 등록 목록을 통째로 바꾸므로 한 번에 하나씩만 돈다.
static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[test]
fn a_registered_but_unopened_document_renders_and_reads_text() {
    if !pdfium_present() {
        return;
    }
    let _guard = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let pdf = PdfThread::shared();
    let path = write_two_page_pdf("known-render.pdf");

    // 열지 않았다: 등록 전에는 모른다.
    assert_eq!(pdf.render_blocking("knownrender01".into(), 0, 400), Err(PdfRenderError::UnknownDocument));

    pdf.register_known_blocking(vec![("knownrender01".into(), path)]).expect("등록");
    let png = pdf.render_blocking("knownrender01".into(), 0, 400).expect("등록된 문서는 저절로 열려 그려져야 한다");
    assert_eq!(&png[..8], &PNG_MAGIC);
    assert!(pdf.page_text_blocking("knownrender01".into(), 0).is_ok(), "글자 읽기도 같아야 한다");

    // 등록하지 않은 문서는 그대로 모른다.
    assert_eq!(pdf.render_blocking("neverregistered".into(), 0, 400), Err(PdfRenderError::UnknownDocument));
}

#[test]
fn a_missing_file_stays_unknown_and_is_not_retried_until_the_file_changes() {
    if !pdfium_present() {
        return;
    }
    let _guard = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let pdf = PdfThread::shared();
    let good = write_two_page_pdf("known-source.pdf");
    let target = good.with_file_name("known-broken.pdf");
    let _ = fs::remove_file(&target);

    // 파일이 없다
    pdf.register_known_blocking(vec![("knownmissing1".into(), target.clone())]).expect("등록");
    assert_eq!(pdf.render_blocking("knownmissing1".into(), 0, 400), Err(PdfRenderError::UnknownDocument));

    // 깨진 파일이 생겼다(수정 시각이 달라졌으니 한 번 더 시도하고, 또 실패한다)
    fs::write(&target, b"not a pdf").expect("깨진 파일");
    let broken_time = fs::metadata(&target).and_then(|m| m.modified()).expect("시각");
    assert_eq!(pdf.render_blocking("knownmissing1".into(), 0, 400), Err(PdfRenderError::UnknownDocument));

    // 같은 수정 시각인 채로 내용만 멀쩡한 PDF 로 바뀌면, 못 열었던 기록 때문에 다시 시도하지 않는다
    fs::copy(&good, &target).expect("복사");
    let file = fs::OpenOptions::new().write(true).open(&target).expect("열기");
    file.set_modified(broken_time).expect("시각 되돌리기");
    drop(file);
    assert_eq!(
        pdf.render_blocking("knownmissing1".into(), 0, 400),
        Err(PdfRenderError::UnknownDocument),
        "수정 시각이 같으면 요청마다 다시 열지 않는다"
    );

    // 파일이 바뀐 것으로 보이면(시각이 달라지면) 다시 시도해 열린다
    let file = fs::OpenOptions::new().write(true).open(&target).expect("열기");
    file.set_modified(SystemTime::now() + Duration::from_secs(5)).expect("시각 올리기");
    drop(file);
    assert!(pdf.render_blocking("knownmissing1".into(), 0, 400).is_ok(), "고쳐진 파일은 다시 열려야 한다");
}

#[test]
fn registering_again_replaces_the_list() {
    if !pdfium_present() {
        return;
    }
    let _guard = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let pdf = PdfThread::shared();
    let path = write_two_page_pdf("known-replace.pdf");
    // 다른 내용의 문서라 doc_id 가 겹치지 않게, 아직 한 번도 열지 않은 id 를 쓴다
    pdf.register_known_blocking(vec![("knownreplace1".into(), path)]).expect("등록");
    pdf.register_known_blocking(Vec::new()).expect("비우기");
    assert_eq!(pdf.render_blocking("knownreplace1".into(), 0, 400), Err(PdfRenderError::UnknownDocument));
}
