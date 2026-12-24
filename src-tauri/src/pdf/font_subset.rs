//! PDF 에 싣는 시스템 글꼴을 쓰는 글자만 남겨 줄인다. PDFium 은 받은 글꼴 파일을 통째로 넣어서, 한글 몇 줄에
//! 맑은 고딕 13MB 가 따라 들어가 PDF 가 수십 배 커졌다.

use std::collections::BTreeMap;
use std::path::Path;

use pdfium_render::prelude::{PdfDocument, PdfFontToken};
use subsetter::GlyphRemapper;

/// `path` 의 글꼴을 `text` 에 나오는 글자만 담아 문서에 싣는다. 줄이지 못하는 글꼴이면 통째로 싣는다.
pub fn embed_font<'t>(document: &mut PdfDocument, path: &Path, text: impl IntoIterator<Item = &'t str>) -> Option<PdfFontToken> {
    let bytes = std::fs::read(path).ok()?;
    let small = subset_font(&bytes, text.into_iter().flat_map(str::chars));
    let fonts = document.fonts_mut();
    if let Some(token) = small.and_then(|font| fonts.load_true_type_from_bytes(&font, true).ok()) {
        return Some(token);
    }
    fonts.load_true_type_from_bytes(&bytes, true).ok()
}

/// 쓰는 글자(와 ASCII)만 남긴 TrueType 글꼴. TTC 면 첫 글꼴이다. glyf 윤곽이 없는 글꼴(CFF)은 None.
pub fn subset_font(data: &[u8], chars: impl Iterator<Item = char>) -> Option<Vec<u8>> {
    let face = ttf_parser::Face::parse(data, 0).ok()?;
    face.tables().glyf?;
    let mut mapper = GlyphRemapper::new();
    let mut cmap = BTreeMap::new();
    for char in (' '..='~').chain(chars) {
        if let Some(glyph) = face.glyph_index(char) {
            cmap.insert(char as u32, mapper.remap(glyph.0));
        }
    }
    let small = subsetter::subset(data, 0, &mapper).ok()?;
    // 줄인 글꼴에는 글자 → 글리프 표(cmap)가 없다. PDFium 은 그 표로 글자를 찾으므로 새로 만들어 넣는다
    with_table(&small, *b"cmap", cmap_table(&cmap))
}

/// 형식 12(32비트 글자 번호) 하나만 든 cmap. 글자마다 구역 하나로 적는다.
fn cmap_table(glyphs: &BTreeMap<u32, u16>) -> Vec<u8> {
    let mut out = Vec::with_capacity(28 + glyphs.len() * 12);
    out.extend(0u16.to_be_bytes()); // 표 버전
    out.extend(1u16.to_be_bytes()); // 하위 표 하나
    out.extend(3u16.to_be_bytes()); // Windows
    out.extend(10u16.to_be_bytes()); // 유니코드 전체
    out.extend(12u32.to_be_bytes()); // 하위 표 자리
    out.extend(12u16.to_be_bytes()); // 형식
    out.extend(0u16.to_be_bytes());
    out.extend((16 + glyphs.len() as u32 * 12).to_be_bytes());
    out.extend(0u32.to_be_bytes()); // 언어
    out.extend((glyphs.len() as u32).to_be_bytes());
    for (char, glyph) in glyphs {
        out.extend(char.to_be_bytes());
        out.extend(char.to_be_bytes());
        out.extend(u32::from(*glyph).to_be_bytes());
    }
    out
}

/// sfnt 글꼴 파일에 표 하나를 더해(있으면 바꿔) 다시 묶는다.
fn with_table(font: &[u8], tag: [u8; 4], table: Vec<u8>) -> Option<Vec<u8>> {
    let word = |at: usize| font.get(at..at + 4).map(|part| u32::from_be_bytes([part[0], part[1], part[2], part[3]]));
    let version = word(0)?;
    let count = usize::from(u16::from_be_bytes([*font.get(4)?, *font.get(5)?]));
    let mut tables: BTreeMap<[u8; 4], Vec<u8>> = BTreeMap::new();
    for index in 0..count {
        let record = 12 + index * 16;
        let name: [u8; 4] = font.get(record..record + 4)?.try_into().ok()?;
        let (start, length) = (word(record + 8)? as usize, word(record + 12)? as usize);
        tables.insert(name, font.get(start..start.checked_add(length)?)?.to_vec());
    }
    tables.insert(tag, table);
    // head 의 전체 확인값은 0 으로 두고 셈한 뒤 채운다
    tables.get_mut(b"head")?.get_mut(8..12)?.fill(0);

    let total = tables.len() as u16;
    let power = 15 - total.leading_zeros() as u16;
    let range = 16u16 << power;
    let mut out = Vec::new();
    out.extend(version.to_be_bytes());
    for value in [total, range, power, total * 16 - range] {
        out.extend(value.to_be_bytes());
    }
    let mut at = 12 + tables.len() * 16;
    let mut head_at = 0;
    for (name, data) in &tables {
        if name == b"head" {
            head_at = at;
        }
        out.extend(name);
        out.extend(checksum(data).to_be_bytes());
        out.extend((at as u32).to_be_bytes());
        out.extend((data.len() as u32).to_be_bytes());
        at += data.len().next_multiple_of(4);
    }
    for data in tables.values() {
        out.extend(data);
        out.resize(out.len().next_multiple_of(4), 0);
    }
    let adjustment = 0xB1B0_AFBAu32.wrapping_sub(checksum(&out));
    out[head_at + 8..head_at + 12].copy_from_slice(&adjustment.to_be_bytes());
    Some(out)
}

fn checksum(data: &[u8]) -> u32 {
    data.chunks(4).fold(0u32, |sum, part| {
        let mut word = [0u8; 4];
        word[..part.len()].copy_from_slice(part);
        sum.wrapping_add(u32::from_be_bytes(word))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_the_used_glyphs_and_finds_them_by_character() {
        let Some(path) = crate::pdf::find_unicode_font() else { return };
        let data = std::fs::read(path).unwrap();
        let Some(small) = subset_font(&data, "안녕 세계".chars()) else { return };
        assert!(small.len() < 200_000, "줄인 글꼴이 {} 바이트", small.len());
        assert_eq!(checksum(&small), 0xB1B0_AFBA);
        let before = ttf_parser::Face::parse(&data, 0).unwrap();
        let after = ttf_parser::Face::parse(&small, 0).unwrap();
        for char in "A안녕세계".chars() {
            let (old, new) = (before.glyph_index(char).unwrap(), after.glyph_index(char).unwrap());
            assert_eq!(before.glyph_hor_advance(old), after.glyph_hor_advance(new), "{char}");
            assert_eq!(before.glyph_bounding_box(old), after.glyph_bounding_box(new), "{char}");
        }
        assert_eq!(after.glyph_index('힣'), None);
    }

    #[test]
    fn refuses_what_is_not_a_font() {
        assert_eq!(subset_font(b"not a font", "a".chars()), None);
    }
}
