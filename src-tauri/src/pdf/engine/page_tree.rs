//! 쪽 트리가 물려주는 값(MediaBox·CropBox·Rotate·Resources)을 각 쪽에 내려 적는다.
//!
//! PDFium 의 `FPDF_MovePages`·쪽 끼워 넣기는 물려받는 값을 챙기지 않아, 쪽이 다른 묶음으로 가면 크기·방향·글꼴이 바뀐다.
//! PDFium 이 암호 없이 통째로 저장한 바이트(객체 하나씩 + 표 모양 xref)만 읽는다. 뜻밖의 모양이면 `None`.

use std::collections::{BTreeMap, HashSet};

const INHERITED: [&[u8]; 4] = [b"/MediaBox", b"/CropBox", b"/Rotate", b"/Resources"];

type Dict<'a> = Vec<(&'a [u8], &'a [u8])>;

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

fn is_space(byte: u8) -> bool {
    matches!(byte, 0 | 9 | 10 | 12 | 13 | 32)
}

fn is_delimiter(byte: u8) -> bool {
    matches!(byte, b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%')
}

impl<'a> Reader<'a> {
    fn space(&mut self) {
        while let Some(&byte) = self.bytes.get(self.at) {
            if byte == b'%' {
                while self.bytes.get(self.at).is_some_and(|&next| next != b'\n' && next != b'\r') {
                    self.at += 1;
                }
            } else if is_space(byte) {
                self.at += 1;
            } else {
                break;
            }
        }
    }

    fn starts(&self, text: &[u8]) -> bool {
        self.bytes.get(self.at..).is_some_and(|rest| rest.starts_with(text))
    }

    fn eat(&mut self, text: &[u8]) -> bool {
        self.space();
        let found = self.starts(text);
        if found {
            self.at += text.len();
        }
        found
    }

    /// 이름·숫자·낱말 하나
    fn word(&mut self) -> Option<&'a [u8]> {
        self.space();
        let start = self.at;
        if self.starts(b"/") {
            self.at += 1;
        }
        while self.bytes.get(self.at).is_some_and(|&byte| !is_space(byte) && !is_delimiter(byte)) {
            self.at += 1;
        }
        (self.at > start).then(|| &self.bytes[start..self.at])
    }

    fn number(&mut self) -> Option<usize> {
        std::str::from_utf8(self.word()?).ok()?.parse().ok()
    }

    /// 값 하나(사전·배열·글·참조 포함)를 건너뛰고 그 바이트를 돌려준다
    fn value(&mut self, depth: u32) -> Option<&'a [u8]> {
        if depth > 64 {
            return None;
        }
        self.space();
        let start = self.at;
        if self.starts(b"<<") {
            self.dict(depth + 1)?;
        } else if self.starts(b"[") {
            self.at += 1;
            while !self.eat(b"]") {
                self.value(depth + 1)?;
            }
        } else if self.starts(b"(") {
            let mut open = 0usize;
            loop {
                match self.bytes.get(self.at)? {
                    b'\\' => self.at += 1,
                    b'(' => open += 1,
                    b')' => open -= 1,
                    _ => {}
                }
                self.at += 1;
                if open == 0 {
                    break;
                }
            }
        } else if self.starts(b"<") {
            while *self.bytes.get(self.at)? != b'>' {
                self.at += 1;
            }
            self.at += 1;
        } else {
            let first = self.word()?;
            // `12 0 R` 은 값 하나다
            if first.iter().all(u8::is_ascii_digit) {
                let end = self.at;
                if !(self.number().is_some() && self.word() == Some(b"R")) {
                    self.at = end;
                }
            }
        }
        Some(&self.bytes[start..self.at])
    }

    fn dict(&mut self, depth: u32) -> Option<Dict<'a>> {
        if !self.eat(b"<<") {
            return None;
        }
        let mut entries = Vec::new();
        while !self.eat(b">>") {
            let key = self.word().filter(|key| key.starts_with(b"/"))?;
            entries.push((key, self.value(depth)?));
        }
        Some(entries)
    }
}

fn get<'a>(dict: &Dict<'a>, key: &[u8]) -> Option<&'a [u8]> {
    dict.iter().find(|entry| entry.0 == key).map(|entry| entry.1)
}

fn reference(value: &[u8]) -> Option<usize> {
    Reader { bytes: value, at: 0 }.number()
}

struct File<'a> {
    bytes: &'a [u8],
    /// 객체 번호 → (자리, 세대)
    offsets: BTreeMap<usize, (usize, usize)>,
}

impl<'a> File<'a> {
    fn object(&self, number: usize) -> Option<Dict<'a>> {
        let mut reader = Reader { bytes: self.bytes, at: self.offsets.get(&number)?.0 };
        if reader.number()? != number {
            return None;
        }
        reader.number()?;
        if reader.word()? != b"obj" {
            return None;
        }
        reader.dict(0)
    }
}

/// 쪽 트리를 돌며 고쳐 쓸 객체를 모은다
fn walk<'a>(
    file: &File<'a>,
    number: usize,
    wanted: &[&'static [u8]],
    mut inherited: Dict<'a>,
    seen: &mut HashSet<usize>,
    out: &mut Vec<(usize, Dict<'a>)>,
) -> Option<()> {
    if !seen.insert(number) || seen.len() > 200_000 {
        return None;
    }
    let mut dict = file.object(number)?;
    let Some(kids) = get(&dict, b"/Kids") else {
        for &key in wanted {
            if get(&dict, key).is_some() {
                continue;
            }
            let value: &[u8] = match get(&inherited, key) {
                Some(value) => value,
                None if key == b"/Rotate" => b"0",
                None if key == b"/Resources" => b"<<>>",
                None if key == b"/CropBox" => get(&dict, b"/MediaBox").unwrap_or(b"[0 0 612 792]"),
                None => b"[0 0 612 792]",
            };
            dict.push((key, value));
        }
        out.push((number, dict));
        return Some(());
    };
    for &key in wanted {
        if let Some(value) = get(&dict, key) {
            inherited.retain(|entry| entry.0 != key);
            inherited.push((key, value));
        }
    }
    // Kids 가 따로 둔 배열 객체면 읽지 않는다(드물다)
    let mut reader = Reader { bytes: kids, at: 0 };
    if !reader.eat(b"[") {
        return None;
    }
    while !reader.eat(b"]") {
        let kid = reference(reader.value(0)?)?;
        walk(file, kid, wanted, inherited.clone(), seen, out)?;
    }
    dict.retain(|entry| !wanted.contains(&entry.0));
    out.push((number, dict));
    Some(())
}

struct Parsed<'a> {
    file: File<'a>,
    trailer: Dict<'a>,
    xref_at: usize,
    /// 쪽 트리 맨 위 객체 번호
    pages: usize,
}

fn parse(bytes: &[u8]) -> Option<Parsed<'_>> {
    let start = bytes.windows(9).rposition(|window| window == b"startxref")?;
    let xref_at = Reader { bytes, at: start + 9 }.number()?;
    let mut reader = Reader { bytes, at: xref_at };
    if !reader.eat(b"xref") {
        return None;
    }
    let mut offsets = BTreeMap::new();
    while !reader.eat(b"trailer") {
        let first = reader.number()?;
        for number in first..first.checked_add(reader.number()?)? {
            let offset = reader.number()?;
            let generation = reader.number()?;
            if reader.word()? == b"n" {
                offsets.insert(number, (offset, generation));
            }
        }
    }
    let trailer = reader.dict(0)?;
    if get(&trailer, b"/Prev").is_some() {
        return None;
    }
    let file = File { bytes, offsets };
    let root = file.object(reference(get(&trailer, b"/Root")?)?)?;
    let pages = reference(get(&root, b"/Pages")?)?;
    Some(Parsed { file, trailer, xref_at, pages })
}

/// `changed` 객체를 바꾼 값으로 파일 뒤에 덧붙인다
fn append_objects(parsed: &Parsed, changed: &[(usize, Dict)]) -> Option<Vec<u8>> {
    let mut out = parsed.file.bytes.to_vec();
    out.push(b'\n');
    let write_dict = |out: &mut Vec<u8>, dict: &Dict| {
        out.extend_from_slice(b"<<");
        for (key, value) in dict {
            out.extend_from_slice(key);
            out.push(b' ');
            out.extend_from_slice(value);
            out.push(b'\n');
        }
        out.extend_from_slice(b">>");
    };
    let mut table = String::from("xref\n");
    for (number, dict) in changed {
        let generation = parsed.file.offsets.get(number).map_or(0, |entry| entry.1);
        table.push_str(&format!("{number} 1\n{:010} {generation:05} n \n", out.len()));
        out.extend_from_slice(format!("{number} {generation} obj\n").as_bytes());
        write_dict(&mut out, dict);
        out.extend_from_slice(b"\nendobj\n");
    }
    let table_at = out.len();
    out.extend_from_slice(table.as_bytes());
    out.extend_from_slice(b"trailer\n");
    let previous = parsed.xref_at.to_string();
    let mut trailer = parsed.trailer.clone();
    trailer.push((b"/Prev", previous.as_bytes()));
    write_dict(&mut out, &trailer);
    out.extend_from_slice(format!("\nstartxref\n{table_at}\n%%EOF\n").as_bytes());
    Some(out)
}

/// 쪽 차례대로 (쪽 객체 번호, 그 쪽이 든 묶음의 객체 번호)
fn leaves(file: &File, number: usize, parent: usize, seen: &mut HashSet<usize>, out: &mut Vec<(usize, usize)>) -> Option<()> {
    if !seen.insert(number) || seen.len() > 200_000 {
        return None;
    }
    let dict = file.object(number)?;
    let Some(kids) = get(&dict, b"/Kids") else {
        out.push((number, parent));
        return Some(());
    };
    let mut reader = Reader { bytes: kids, at: 0 };
    if !reader.eat(b"[") {
        return None;
    }
    while !reader.eat(b"]") {
        leaves(file, reference(reader.value(0)?)?, number, seen, out)?;
    }
    Some(())
}

/// 쪽 차례대로 쪽 객체의 번호
pub(in crate::pdf) fn page_numbers(bytes: &[u8]) -> Option<Vec<usize>> {
    let parsed = parse(bytes)?;
    let mut out = Vec::new();
    leaves(&parsed.file, parsed.pages, 0, &mut HashSet::new(), &mut out)?;
    Some(out.into_iter().map(|(number, _)| number).collect())
}

/// `replaced` 의 쪽은 지우고 새로 만든 쪽이라 객체 번호가 바뀌었다. 새 쪽을 예전 번호(`before`)로 옮겨,
/// 그 쪽을 가리키던 목차·링크·이름 붙인 자리가 그대로 이어지게 한다.
pub(in crate::pdf) fn restore_page_numbers(bytes: &[u8], before: &[usize], replaced: &[i32]) -> Option<Vec<u8>> {
    let parsed = parse(bytes)?;
    let mut now = Vec::new();
    leaves(&parsed.file, parsed.pages, 0, &mut HashSet::new(), &mut now)?;
    if now.len() != before.len() {
        return None;
    }
    let mut renamed = BTreeMap::new();
    let mut parents = std::collections::BTreeSet::new();
    let mut changed = Vec::new();
    for &page in replaced {
        let index = usize::try_from(page).ok()?;
        let (&old, &(new, parent)) = (before.get(index)?, now.get(index)?);
        if old == new {
            continue;
        }
        // 예전 번호에 아직 내용이 있으면 손대지 않는다: 덧붙여 저장하면 그 내용이 파일에 남는다
        if parsed.file.object(old).is_some() {
            return None;
        }
        renamed.insert(new, old);
        parents.insert(parent);
        changed.push((old, parsed.file.object(new)?));
    }
    let mut kids_of = Vec::new();
    for &parent in &parents {
        let dict = parsed.file.object(parent)?;
        let mut reader = Reader { bytes: get(&dict, b"/Kids")?, at: 0 };
        if !reader.eat(b"[") {
            return None;
        }
        let mut kids = String::from("[");
        while !reader.eat(b"]") {
            let kid = reference(reader.value(0)?)?;
            let number = renamed.get(&kid).copied().unwrap_or(kid);
            // 옮겨 온 쪽은 세대 0 으로 적는다
            let generation = if renamed.contains_key(&kid) { 0 } else { parsed.file.offsets.get(&kid)?.1 };
            kids.push_str(&format!("{number} {generation} R "));
        }
        kids.push(']');
        kids_of.push((parent, kids));
    }
    for (parent, kids) in &kids_of {
        let mut dict = parsed.file.object(*parent)?;
        for entry in &mut dict {
            if entry.0 == b"/Kids" {
                entry.1 = kids.as_bytes();
            }
        }
        changed.push((*parent, dict));
    }
    if changed.is_empty() {
        return Some(bytes.to_vec());
    }
    changed.sort_by_key(|entry| entry.0);
    append_objects(&parsed, &changed)
}

/// 묶음이 물려주는 값이 있으면 쪽마다 내려 적은 바이트를(덧붙여 저장), 없으면 그대로 돌려준다.
pub(super) fn push_down(bytes: &[u8]) -> Option<Vec<u8>> {
    let parsed = parse(bytes)?;
    let (file, pages) = (&parsed.file, parsed.pages);

    let wanted: Vec<&'static [u8]> = {
        let mut found = HashSet::new();
        let mut queue = vec![pages];
        let mut seen = HashSet::new();
        while let Some(number) = queue.pop() {
            if !seen.insert(number) {
                return None;
            }
            let dict = file.object(number)?;
            let Some(kids) = get(&dict, b"/Kids") else { continue };
            found.extend(INHERITED.into_iter().filter(|key| get(&dict, key).is_some()));
            let mut reader = Reader { bytes: kids, at: 0 };
            if !reader.eat(b"[") {
                return None;
            }
            while !reader.eat(b"]") {
                queue.push(reference(reader.value(0)?)?);
            }
        }
        INHERITED.into_iter().filter(|key| found.contains(key)).collect()
    };
    if wanted.is_empty() {
        return Some(bytes.to_vec());
    }

    let mut changed = Vec::new();
    walk(file, pages, &wanted, Vec::new(), &mut HashSet::new(), &mut changed)?;
    changed.sort_by_key(|entry| entry.0);

    append_objects(&parsed, &changed)
}
