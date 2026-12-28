"""Pure-Python decoder for MathType OLE objects (`oleObject*.bin`) in .docx files.

Supports:
1. MathType 7 `TeX Input Language` embedded source (`TeX Input Language\\x00<tex>\\x00`),
   which preserves the exact author-typed LaTeX.
2. MTEF v5 binary record fallback (`DSMT4` / `MTEF 5`) for older MathType 5/6
   equations that do not embed `TeX Input Language`.
"""

from __future__ import annotations

import re

# MTEF v5 record tags
_END = 0
_LINE = 1
_CHAR = 2
_TMPL = 3
_PILE = 4
_MATRIX = 5
_EMBELL = 6
_RULER = 7
_FONT_STYLE_DEF = 8
_SIZE = 9
_FULL = 10
_SUB = 11
_SUB2 = 12
_SYM = 13
_SUBSYM = 14
_COLOR = 15
_COLOR_DEF = 16
_FONT_DEF = 17
_EQN_PREFS = 18
_ENCODING_DEF = 19

# MTEF v5 template selectors
_TM_ANGLE = 0
_TM_PAREN = 1
_TM_BRACE = 2
_TM_BRACK = 3
_TM_BAR = 4
_TM_DBAR = 5
_TM_FLOOR = 6
_TM_CEILING = 7
_TM_OBRACK = 8
_TM_INTERVAL = 9
_TM_ROOT = 10
_TM_FRACT = 11
_TM_UBAR = 12
_TM_OBAR = 13
_TM_ARROW = 14
_TM_INTEG = 15
_TM_SUM = 16
_TM_PROD = 17
_TM_COPROD = 18
_TM_UNION = 19
_TM_INTER = 20
_TM_LIM = 23
_TM_SUP = 27
_TM_SUB = 28
_TM_SUBSUP = 29
_TM_VEC = 31
_TM_HAT = 32
_TM_ARC = 33
_TM_TDE = 34
_TM_DIRAC = 40

_CHAR_MAP: dict[int, str] = {
    0x00B1: r"\pm ",
    0x00D7: r"\times ",
    0x00F7: r"\div ",
    0x00B7: r"\cdot ",
    0x2212: "-",
    0x221E: r"\infty ",
    0x2260: r"\neq ",
    0x2264: r"\leq ",
    0x2265: r"\geq ",
    0x2248: r"\approx ",
    0x221A: r"\sqrt",
    0x222B: r"\int ",
    0x2211: r"\sum ",
    0x220F: r"\prod ",
    0x2208: r"\in ",
    0x2209: r"\notin ",
    0x2282: r"\subset ",
    0x222A: r"\cup ",
    0x2229: r"\cap ",
    0x2200: r"\forall ",
    0x2203: r"\exists ",
    0x21D2: r"\Rightarrow ",
    0x21D4: r"\Leftrightarrow ",
    0x2192: r"\to ",
    0x03B1: r"\alpha ",
    0x03B2: r"\beta ",
    0x03B3: r"\gamma ",
    0x03B4: r"\delta ",
    0x03B8: r"\theta ",
    0x03BB: r"\lambda ",
    0x03BC: r"\mu ",
    0x03C0: r"\pi ",
    0x03C3: r"\sigma ",
    0x03C6: r"\varphi ",
    0x03C9: r"\omega ",
    0x0394: r"\Delta ",
    0x03A9: r"\Omega ",
    0x211D: r"\mathbb{R}",
    0x2115: r"\mathbb{N}",
    0x2124: r"\mathbb{Z}",
}


def _clean_latex(tex: str) -> str:
    """Normalize raw TeX extracted from MathType into clean inline `$...$` LaTeX."""
    s = tex.strip()
    if not s:
        return ""
    # Strip redundant outer braces `{ABC.A'B'C'}` -> `ABC.A'B'C'`
    while len(s) >= 2 and s[0] == "{" and s[-1] == "}":
        depth = 0
        balanced_outer = True
        for i, ch in enumerate(s):
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0 and i < len(s) - 1:
                    balanced_outer = False
                    break
        if balanced_outer and depth == 0:
            s = s[1:-1].strip()
        else:
            break
    s = s.replace("\r", " ").replace("\n", " ")
    s = re.sub(r"\s+", " ", s).strip()
    if not s:
        return ""
    if s.startswith("$") and s.endswith("$"):
        return s
    return f"${s}$"


def _extract_tex_input_language(raw: bytes) -> str | None:
    marker = b"TeX Input Language\x00"
    pos = raw.find(marker)
    if pos == -1:
        return None
    start = pos + len(marker)
    end = raw.find(b"\x00", start)
    if end == -1:
        end = min(len(raw), start + 1024)
    tex = raw[start:end].decode("utf-8", errors="replace").strip()
    return _clean_latex(tex) or None


class _MtefReader:
    """Minimal MTEF v5 binary parser for equations lacking `TeX Input Language`."""

    def __init__(self, buf: bytes, pos: int) -> None:
        self.buf = buf
        self.pos = pos

    def u8(self) -> int:
        if self.pos >= len(self.buf):
            return 0
        v = self.buf[self.pos]
        self.pos += 1
        return v

    def u16(self) -> int:
        if self.pos + 2 > len(self.buf):
            return 0
        v = self.buf[self.pos] | (self.buf[self.pos + 1] << 8)
        self.pos += 2
        return v

    def cstr(self) -> str:
        start = self.pos
        while self.pos < len(self.buf) and self.buf[self.pos] != 0:
            self.pos += 1
        s = self.buf[start : self.pos].decode("latin-1", errors="ignore")
        if self.pos < len(self.buf):
            self.pos += 1
        return s

    def read_nudge(self) -> None:
        b1 = self.u8()
        b2 = self.u8()
        if b1 == 128 and b2 == 128:
            self.pos += 4

    def parse_list(self) -> str:
        out: list[str] = []
        while self.pos < len(self.buf):
            tag_byte = self.u8()
            rec = tag_byte & 0x7F
            if rec == _END:
                break
            elif rec == _LINE:
                opts = self.u8()
                if opts & 0x08:
                    self.read_nudge()
                if opts & 0x04:
                    self.u16()  # line spacing
                if not (opts & 0x01):
                    out.append(self.parse_list())
            elif rec == _CHAR:
                opts = self.u8()
                if opts & 0x08:
                    self.read_nudge()
                _typeface = self.u8()
                code = self.u16()
                if opts & 0x02:
                    # embellishment list
                    while self.pos < len(self.buf):
                        et = self.u8() & 0x7F
                        if et == _END:
                            break
                        if et == _EMBELL:
                            eo = self.u8()
                            if eo & 0x08:
                                self.read_nudge()
                            self.u8()
                ch = _CHAR_MAP.get(code)
                if ch is None:
                    ch = chr(code) if 32 <= code < 127 or code > 160 else ""
                out.append(ch)
            elif rec == _TMPL:
                opts = self.u8()
                if opts & 0x08:
                    self.read_nudge()
                sel = self.u8()
                _var = self.u16()
                if _var & 0x8000:
                    pass
                _tmpl_opts = self.u8()
                slots: list[str] = []
                # Read subobjects until END
                while self.pos < len(self.buf):
                    peek = self.buf[self.pos] & 0x7F
                    if peek == _END:
                        self.pos += 1
                        break
                    if peek == _LINE:
                        self.pos += 1
                        lo = self.u8()
                        if lo & 0x08:
                            self.read_nudge()
                        if lo & 0x04:
                            self.u16()
                        slots.append("" if (lo & 0x01) else self.parse_list())
                    else:
                        slots.append(self.parse_list())
                        break
                out.append(_format_template(sel, slots))
            elif rec == _PILE:
                opts = self.u8()
                if opts & 0x08:
                    self.read_nudge()
                self.u8()
                self.u8()
                if opts & 0x02:
                    self.parse_list()  # ruler
                rows: list[str] = []
                while self.pos < len(self.buf) and (self.buf[self.pos] & 0x7F) != _END:
                    if (self.buf[self.pos] & 0x7F) == _LINE:
                        self.pos += 1
                        lo = self.u8()
                        if lo & 0x08:
                            self.read_nudge()
                        if lo & 0x04:
                            self.u16()
                        rows.append("" if (lo & 0x01) else self.parse_list())
                    else:
                        break
                if self.pos < len(self.buf) and (self.buf[self.pos] & 0x7F) == _END:
                    self.pos += 1
                out.append(r" \\ ".join(r for r in rows if r))
            elif rec == _MATRIX:
                opts = self.u8()
                if opts & 0x08:
                    self.read_nudge()
                self.u8()
                self.u8()
                self.u8()
                nrows = self.u8()
                ncols = self.u8()
                self.pos += (nrows + 1 + ncols + 1 + 3) // 4
                cells: list[str] = []
                for _ in range(nrows * ncols):
                    if self.pos >= len(self.buf) or (self.buf[self.pos] & 0x7F) == _END:
                        break
                    if (self.buf[self.pos] & 0x7F) == _LINE:
                        self.pos += 1
                        lo = self.u8()
                        if lo & 0x08:
                            self.read_nudge()
                        if lo & 0x04:
                            self.u16()
                        cells.append("" if (lo & 0x01) else self.parse_list())
                if self.pos < len(self.buf) and (self.buf[self.pos] & 0x7F) == _END:
                    self.pos += 1
                out.append(" ".join(c for c in cells if c))
            elif rec == _FONT_STYLE_DEF:
                self.u16()
                self.u8()
            elif rec in (_FULL, _SUB, _SUB2, _SYM, _SUBSYM):
                pass
            elif rec == _SIZE:
                self.u8()
                self.u16()
            elif rec == _COLOR:
                self.u16()
            elif rec == _COLOR_DEF:
                self.u8()
                self.u16()
                self.u16()
                self.u16()
                self.cstr()
            elif rec == _FONT_DEF:
                self.u8()
                self.cstr()
            elif rec == _ENCODING_DEF:
                self.cstr()
            elif rec == _EQN_PREFS:
                opts = self.u8()
                n_sizes = self.u8()
                self.pos += n_sizes * 2
                n_spaces = self.u8()
                self.pos += n_spaces * 2
                n_styles = self.u8()
                self.pos += n_styles
            elif rec == _RULER:
                n_stops = self.u8()
                self.pos += n_stops * 3
            else:
                break
        return "".join(out)


def _format_template(sel: int, slots: list[str]) -> str:
    s0 = slots[0] if len(slots) > 0 else ""
    s1 = slots[1] if len(slots) > 1 else ""
    s2 = slots[2] if len(slots) > 2 else ""
    if sel == _TM_FRACT:
        return rf"\frac{{{s0}}}{{{s1}}}"
    if sel == _TM_ROOT:
        return rf"\sqrt[{s1}]{{{s0}}}" if s1 else rf"\sqrt{{{s0}}}"
    if sel == _TM_SUP:
        return f"^{{{s0}}}" if not s1 else f"{s0}^{{{s1}}}"
    if sel == _TM_SUB:
        return f"_{{{s0}}}" if not s1 else f"{s0}_{{{s1}}}"
    if sel == _TM_SUBSUP:
        return f"_{{{s0}}}^{{{s1}}}"
    if sel == _TM_PAREN:
        return f"({s0})"
    if sel == _TM_BRACK:
        return f"[{s0}]"
    if sel == _TM_BRACE:
        return rf"\{{{s0}\}}"
    if sel == _TM_BAR:
        return f"|{s0}|"
    if sel == _TM_VEC:
        return rf"\overrightarrow{{{s0}}}"
    if sel == _TM_HAT:
        return rf"\widehat{{{s0}}}"
    if sel in (_TM_INTEG, _TM_SUM, _TM_PROD):
        op = {_TM_INTEG: r"\int", _TM_SUM: r"\sum", _TM_PROD: r"\prod"}[sel]
        sub = f"_{{{s1}}}" if s1 else ""
        sup = f"^{{{s2}}}" if s2 else ""
        return f"{op}{sub}{sup} {s0}"
    return " ".join(x for x in slots if x)


def _extract_mtef_fallback(raw: bytes) -> str | None:
    pos = raw.find(b"\x05\x01\x00")
    if pos == -1:
        pos = raw.find(b"\x05\x00\x00")
    if pos == -1:
        return None
    # Skip MTEF 5 header (5 bytes: ver, platform, product, prod_ver, prod_subver) + app string + inline byte
    cur = pos + 5
    while cur < len(raw) and raw[cur] != 0:
        cur += 1
    cur += 2  # null terminator + inline byte
    if cur >= len(raw):
        return None
    reader = _MtefReader(raw, cur)
    parsed = reader.parse_list()
    return _clean_latex(parsed) or None


def decode_mathtype_ole_to_latex(raw_bytes: bytes) -> str | None:
    """Decode a MathType `oleObject*.bin` payload into `$...$` LaTeX."""
    if not raw_bytes:
        return None
    tex = _extract_tex_input_language(raw_bytes)
    if tex:
        return tex
    return _extract_mtef_fallback(raw_bytes)
