//! 인쇄. 웹뷰에 준비된 종이(`@media print`)를 프린터나 PDF 파일로 바로 보낸다.
//!
//! `window.print()` 는 Edge 의 인쇄 창을 띄우고 종이 위아래에 날짜와 `tauri.localhost` 주소를 찍는다.
//! 여기서는 WebView2 의 `Print`·`PrintToPdf` 를 써서 브라우저 창 없이, 머리말·꼬리말 없이 찍는다.
//! 프린터·매수·색·양면은 앱의 인쇄 창에서 고른다. Windows 밖에서는 `supported: false` 를 주고 운영체제 인쇄 창을 쓴다.

use std::path::PathBuf;

use tauri::{AppHandle, Manager, State, WebviewWindow};

use crate::pdf::{PdfDocMeta, PdfThread};

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Printer {
    pub name: String,
    pub is_default: bool,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterList {
    /// 앱이 프린터로 바로 보낼 수 있는가
    pub supported: bool,
    pub printers: Vec<Printer>,
}

/// 프린터가 할 수 있는 일. 드라이버가 답하지 않은 것은 할 수 있다고 본다(막아 두면 쓸 길이 없다)
#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PrinterAbility {
    pub papers: Vec<&'static str>,
    pub color: bool,
    pub duplex: bool,
}

#[derive(serde::Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Duplex {
    Off,
    LongEdge,
    ShortEdge,
}

/// 종이 한 장의 모양. 화면이 만든 `@page` 와 같은 값이다
#[derive(serde::Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Sheet {
    /// 돌린 뒤의 폭·높이(가로 방향이면 폭이 길다)
    pub width_mm: f64,
    pub height_mm: f64,
    pub margin_mm: f64,
}

#[derive(serde::Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PrintJob {
    pub printer: String,
    pub sheet: Sheet,
    pub copies: u32,
    pub color: bool,
    pub duplex: Duplex,
    /// 찍을 장("1-3,5"). 비면 전부
    pub ranges: String,
}

const MAX_COPIES: u32 = 999;

fn check_sheet(sheet: &Sheet) -> Result<(), String> {
    let fits = |value: f64| value.is_finite() && (20.0..=2000.0).contains(&value);
    if fits(sheet.width_mm) && fits(sheet.height_mm) && sheet.margin_mm.is_finite() && (0.0..=100.0).contains(&sheet.margin_mm) {
        Ok(())
    } else {
        Err(tr!("용지 크기가 올바르지 않습니다", "Invalid paper size"))
    }
}

fn check_ranges(ranges: &str) -> Result<(), String> {
    if ranges.chars().all(|ch| ch.is_ascii_digit() || matches!(ch, '-' | ',')) {
        Ok(())
    } else {
        Err(tr!("쪽 범위가 올바르지 않습니다", "Invalid page range"))
    }
}

#[tauri::command]
pub async fn print_printers() -> Result<PrinterList, String> {
    tauri::async_runtime::spawn_blocking(platform::printers).await.map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn print_printer_ability(name: String) -> Result<PrinterAbility, String> {
    tauri::async_runtime::spawn_blocking(move || platform::ability(&name)).await.map_err(|err| err.to_string())
}

/// 이 창에 준비된 종이를 프린터로 보낸다. 인쇄 대기열에 들어가면 끝난다
#[tauri::command]
pub async fn print_window(window: WebviewWindow, job: PrintJob) -> Result<(), String> {
    check_sheet(&job.sheet)?;
    check_ranges(&job.ranges)?;
    platform::print(&window, PrintJob { copies: job.copies.clamp(1, MAX_COPIES), ..job }).await
}

/// 이 창에 준비된 종이를 PDF 로 저장한다. 저장 창에서 고른 자리만 받는다
#[tauri::command]
pub async fn print_window_to_pdf(app: AppHandle, window: WebviewWindow, path: String, sheet: Sheet, ranges: String) -> Result<(), String> {
    crate::fs_scope::ensure_allowed(&app, &path)?;
    check_sheet(&sheet)?;
    check_ranges(&ranges)?;
    platform::print_to_pdf(&window, PathBuf::from(path), sheet, ranges).await
}

/// 미리보기 PDF 를 두는 앱 캐시 폴더
fn preview_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_cache_dir().map_err(|err| err.to_string())?.join("print-preview"))
}

/// 이 창에 준비된 종이를 임시 PDF 로 만들어 연다(Markdown 미리보기: 몇 장이고 어디서 끊기는지)
#[tauri::command]
pub async fn print_preview(app: AppHandle, window: WebviewWindow, pdf: State<'_, PdfThread>, sheet: Sheet) -> Result<PdfDocMeta, String> {
    check_sheet(&sheet)?;
    let dir = preview_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|err| tr!("미리보기를 만들지 못했습니다: {err}", "Could not make the preview: {err}"))?;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|time| time.as_nanos()).unwrap_or_default();
    let path = dir.join(format!("{}-{stamp}.pdf", window.label()));
    platform::print_to_pdf(&window, path.clone(), sheet, String::new()).await?;
    let pdf = pdf.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let opened = pdf.open_blocking(path.clone());
        // 문서 글이 든 파일을 남기지 않는다. 열어 둔 핸들은 파일을 지워도 읽을 수 있다
        let _ = std::fs::remove_file(&path);
        opened
    })
    .await
    .map_err(|err| err.to_string())?
}

/// 다 쓴 미리보기 문서를 닫는다
#[tauri::command]
pub async fn print_preview_clear(pdf: State<'_, PdfThread>, doc_ids: Vec<String>) -> Result<(), String> {
    let pdf = pdf.inner().clone();
    tauri::async_runtime::spawn_blocking(move || doc_ids.into_iter().for_each(|doc_id| pdf.close_blocking(doc_id)))
        .await
        .map_err(|err| err.to_string())
}

/// 앱이 도중에 꺼져 남은 미리보기를 켤 때 치운다
pub fn sweep_previews(app: &AppHandle) {
    if let Ok(dir) = preview_dir(app) {
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[cfg(windows)]
mod platform {
    use std::path::PathBuf;
    use std::sync::mpsc::{channel, Sender};
    use std::time::Duration;

    use tauri::WebviewWindow;
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::{PrintCompletedHandler, PrintToPdfCompletedHandler};
    use windows::Win32::Graphics::Printing::{
        EnumPrintersW, GetDefaultPrinterW, PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL, PRINTER_INFO_4W,
    };
    use windows::Win32::Storage::Xps::{DeviceCapabilitiesW, DC_COLORDEVICE, DC_DUPLEX, DC_PAPERS, PRINTER_DEVICE_CAPABILITIES};
    use windows_core::{Interface, HSTRING, PWSTR};

    use super::{Duplex, PrintJob, Printer, PrinterAbility, PrinterList, Sheet};

    /// 저장 창을 따로 띄우는 Windows 의 PDF 프린터. 앱의 「PDF로 저장」이 같은 일을 하므로 목록에서 뺀다
    const SYSTEM_PDF_PRINTER: &str = "Microsoft Print to PDF";
    /// 큰 문서를 대기열에 넣는 데 걸리는 시간까지 기다린다
    const PRINT_WAIT: Duration = Duration::from_secs(600);

    pub fn printers() -> Result<PrinterList, String> {
        let default = default_printer();
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        let (mut needed, mut count) = (0u32, 0u32);
        // 첫 번째는 필요한 크기만 묻는다(버퍼가 모자라다는 오류가 정상이다)
        let _ = unsafe { EnumPrintersW(flags, None, 4, None, &mut needed, &mut count) };
        let mut printers = Vec::new();
        if needed > 0 {
            // PRINTER_INFO_4W 가 놓일 자리라 포인터 크기로 맞춰 잡는다
            let mut buffer = vec![0u64; (needed as usize).div_ceil(8)];
            let bytes = unsafe { std::slice::from_raw_parts_mut(buffer.as_mut_ptr().cast::<u8>(), buffer.len() * 8) };
            unsafe { EnumPrintersW(flags, None, 4, Some(bytes), &mut needed, &mut count) }
                .map_err(|err| tr!("프린터 목록을 읽지 못했습니다: {err}", "Could not read the printer list: {err}"))?;
            let rows = unsafe { std::slice::from_raw_parts(buffer.as_ptr().cast::<PRINTER_INFO_4W>(), count as usize) };
            for row in rows {
                let Ok(name) = (unsafe { row.pPrinterName.to_string() }) else { continue };
                if name != SYSTEM_PDF_PRINTER {
                    printers.push(Printer { is_default: default.as_deref() == Some(name.as_str()), name });
                }
            }
        }
        printers.sort_by_key(|printer| (!printer.is_default, printer.name.to_lowercase()));
        Ok(PrinterList { supported: true, printers })
    }

    fn default_printer() -> Option<String> {
        let mut length = 0u32;
        let _ = unsafe { GetDefaultPrinterW(None, &mut length) };
        if length == 0 {
            return None;
        }
        let mut name = vec![0u16; length as usize];
        unsafe { GetDefaultPrinterW(Some(PWSTR(name.as_mut_ptr())), &mut length) }.ok().ok()?;
        Some(String::from_utf16_lossy(&name).trim_end_matches('\0').to_owned())
    }

    pub fn ability(name: &str) -> PrinterAbility {
        let device = HSTRING::from(name);
        let ask = |what: PRINTER_DEVICE_CAPABILITIES, out: Option<PWSTR>| unsafe { DeviceCapabilitiesW(&device, None, what, out, None) };
        let count = ask(DC_PAPERS, None);
        let mut ids = vec![0u16; count.max(0) as usize];
        let read = if ids.is_empty() { 0 } else { ask(DC_PAPERS, Some(PWSTR(ids.as_mut_ptr()))) };
        ids.truncate(read.max(0) as usize);
        PrinterAbility { papers: papers_of(&ids), color: ask(DC_COLORDEVICE, None) != 0, duplex: ask(DC_DUPLEX, None) != 0 }
    }

    /// DMPAPER 번호 → 앱이 아는 용지. 드라이버가 아무것도 주지 않으면 다 된다고 본다
    pub(super) fn papers_of(ids: &[u16]) -> Vec<&'static str> {
        let known = [(9u16, "A4"), (1, "Letter"), (8, "A3")];
        let found: Vec<_> = known.iter().filter(|(id, _)| ids.contains(id)).map(|(_, name)| *name).collect();
        if found.is_empty() { known.iter().map(|(_, name)| *name).collect() } else { found }
    }

    fn failed(err: windows_core::Error) -> String {
        err.to_string()
    }

    /// 머리말·꼬리말 없는 인쇄 설정. 길이는 인치다
    unsafe fn settings(webview: &tauri::webview::PlatformWebview, sheet: &Sheet, ranges: &str) -> Result<ICoreWebView2PrintSettings, String> {
        let environment: ICoreWebView2Environment6 = webview.environment().cast().map_err(failed)?;
        let settings = environment.CreatePrintSettings().map_err(failed)?;
        let landscape = sheet.width_mm > sheet.height_mm;
        // 용지는 늘 세로로 주고 방향을 따로 준다(프린터 드라이버의 용지는 세로 기준이다)
        let (short, long) = if landscape { (sheet.height_mm, sheet.width_mm) } else { (sheet.width_mm, sheet.height_mm) };
        (|| {
            settings.SetOrientation(if landscape { COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE } else { COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT })?;
            settings.SetPageWidth(short / 25.4)?;
            settings.SetPageHeight(long / 25.4)?;
            let margin = sheet.margin_mm / 25.4;
            settings.SetMarginTop(margin)?;
            settings.SetMarginBottom(margin)?;
            settings.SetMarginLeft(margin)?;
            settings.SetMarginRight(margin)?;
            settings.SetScaleFactor(1.0)?;
            settings.SetShouldPrintBackgrounds(true)?;
            settings.SetShouldPrintHeaderAndFooter(false)?;
            if !ranges.is_empty() {
                settings.cast::<ICoreWebView2PrintSettings2>()?.SetPageRanges(&HSTRING::from(ranges))?;
            }
            Ok(())
        })()
        .map_err(failed)?;
        Ok(settings)
    }

    /// 창의 웹뷰에서 일을 시작하고 끝났다는 답을 기다린다
    async fn run(
        window: &WebviewWindow,
        start: impl FnOnce(&tauri::webview::PlatformWebview, Sender<Result<(), String>>) -> Result<(), String> + Send + 'static,
    ) -> Result<(), String> {
        let (done, wait) = channel();
        window
            .with_webview(move |webview| {
                let sender = done.clone();
                if let Err(message) = start(&webview, done) {
                    let _ = sender.send(Err(message));
                }
            })
            .map_err(|err| tr!("웹뷰에 닿지 못했습니다: {err}", "Could not reach the WebView2: {err}"))?;
        tauri::async_runtime::spawn_blocking(move || {
            wait.recv_timeout(PRINT_WAIT).map_err(|_| tr!("프린터가 답하지 않습니다", "The printer is not responding"))?
        })
        .await
        .map_err(|err| err.to_string())?
    }

    pub async fn print(window: &WebviewWindow, job: PrintJob) -> Result<(), String> {
        run(window, move |webview, done| unsafe {
            let core: ICoreWebView2_16 = webview.controller().CoreWebView2().and_then(|core| core.cast()).map_err(failed)?;
            let settings = settings(webview, &job.sheet, &job.ranges)?;
            let more: ICoreWebView2PrintSettings2 = settings.cast().map_err(failed)?;
            (|| {
                more.SetPrinterName(&HSTRING::from(job.printer.as_str()))?;
                more.SetMediaSize(COREWEBVIEW2_PRINT_MEDIA_SIZE_CUSTOM)?;
                more.SetCopies(job.copies as i32)?;
                more.SetCollation(COREWEBVIEW2_PRINT_COLLATION_COLLATED)?;
                more.SetColorMode(if job.color { COREWEBVIEW2_PRINT_COLOR_MODE_COLOR } else { COREWEBVIEW2_PRINT_COLOR_MODE_GRAYSCALE })?;
                more.SetDuplex(match job.duplex {
                    Duplex::Off => COREWEBVIEW2_PRINT_DUPLEX_ONE_SIDED,
                    Duplex::LongEdge => COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_LONG_EDGE,
                    Duplex::ShortEdge => COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_SHORT_EDGE,
                })
            })()
            .map_err(failed)?;
            let handler = PrintCompletedHandler::create(Box::new(move |result, status| {
                let _ = done.send(result.map_err(failed).and_then(|()| match status {
                    COREWEBVIEW2_PRINT_STATUS_SUCCEEDED => Ok(()),
                    COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE => {
                        Err(tr!("프린터를 쓸 수 없습니다. 연결과 전원을 확인하세요", "The printer is unavailable. Check its connection and power"))
                    }
                    _ => Err(tr!("프린터가 작업을 받지 않았습니다", "The printer did not accept the job")),
                }));
                Ok(())
            }));
            core.Print(&settings, &handler).map_err(failed)
        })
        .await
    }

    pub async fn print_to_pdf(window: &WebviewWindow, path: PathBuf, sheet: Sheet, ranges: String) -> Result<(), String> {
        run(window, move |webview, done| unsafe {
            let core: ICoreWebView2_7 = webview.controller().CoreWebView2().and_then(|core| core.cast()).map_err(failed)?;
            let settings = settings(webview, &sheet, &ranges)?;
            let handler = PrintToPdfCompletedHandler::create(Box::new(move |result, saved| {
                let _ = done.send(result.map_err(failed).and_then(|()| {
                    if saved {
                        Ok(())
                    } else {
                        Err(tr!("PDF 파일을 쓰지 못했습니다. 다른 앱에서 열려 있으면 닫으세요", "Could not write the PDF file. Close it if another app has it open"))
                    }
                }));
                Ok(())
            }));
            core.PrintToPdf(&HSTRING::from(path.as_os_str()), &settings, &handler).map_err(failed)
        })
        .await
    }
}

#[cfg(not(windows))]
mod platform {
    use std::path::PathBuf;

    use tauri::WebviewWindow;

    use super::{PrintJob, PrinterAbility, PrinterList, Sheet};

    pub fn printers() -> Result<PrinterList, String> {
        Ok(PrinterList { supported: false, printers: Vec::new() })
    }

    pub fn ability(_name: &str) -> PrinterAbility {
        PrinterAbility { papers: vec!["A4", "Letter", "A3"], color: true, duplex: true }
    }

    fn unsupported() -> String {
        tr!("이 운영체제에서는 시스템 인쇄 창을 씁니다", "This system uses its own print window")
    }

    pub async fn print(_window: &WebviewWindow, _job: PrintJob) -> Result<(), String> {
        Err(unsupported())
    }

    pub async fn print_to_pdf(_window: &WebviewWindow, _path: PathBuf, _sheet: Sheet, _ranges: String) -> Result<(), String> {
        Err(unsupported())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn odd_paper_and_ranges_are_refused() {
        let sheet = |width_mm, margin_mm| Sheet { width_mm, height_mm: 297.0, margin_mm };
        assert!(check_sheet(&sheet(210.0, 10.0)).is_ok());
        assert!(check_sheet(&sheet(f64::NAN, 10.0)).is_err());
        assert!(check_sheet(&sheet(210.0, -1.0)).is_err());
        assert!(check_ranges("1-3,5").is_ok());
        assert!(check_ranges("1;2").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn papers_follow_the_driver() {
        assert_eq!(platform::papers_of(&[9, 1, 11]), ["A4", "Letter"]);
        assert_eq!(platform::papers_of(&[]), ["A4", "Letter", "A3"]);
    }
}
