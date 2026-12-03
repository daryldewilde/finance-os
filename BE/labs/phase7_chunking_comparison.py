"""Phase 7 Part A: Real PDF Extraction & Chunking Strategy Comparison."""

import asyncio
import sys
from pathlib import Path

BE_DIR = Path(__file__).resolve().parent.parent
if str(BE_DIR) not in sys.path:
    sys.path.insert(0, str(BE_DIR))

from config import settings  # noqa: E402
from embeddings import cosine_similarity, embed_texts  # noqa: E402
from rag import TextChunk, chunk_fixed_chars, chunk_structured_lines  # noqa: E402
from statement_processing import extract_statement_text  # noqa: E402

STATEMENT_PAGES: list[list[str]] = [
    [
        "=== ACCOUNT SUMMARY ===",
        "Bank: Atlantic Commercial Bank | Currency: XOF (FCFA)",
        "Account Holder: Daryl Nfoye | Account: ****-4821",
        "Statement Period: 2026-10-01 to 2026-10-31",
        "Opening Balance: 420,000 FCFA | Closing Balance: 512,350 FCFA",
        "Monthly Salary Deposit: +650,000 FCFA on 2026-10-02",
        "=== CARD TRANSACTIONS ===",
        "2026-10-03 | CARREFOUR MARKET AKWA | Groceries | -34,200 FCFA",
        "2026-10-05 | BLUE BOTTLE COFFEE | Dining | -4,500 FCFA",
        "2026-10-08 | PHARMACIE DU PLATEAU | Health | -12,800 FCFA",
        "2026-10-10 | BAKERY PAIN CHAUD | Dining | -3,200 FCFA",
        "2026-10-12 | SUPER U BONAPRISO | Groceries | -28,500 FCFA",
    ],
    [
        "=== TRAVEL AND UTILITIES ===",
        "2026-10-14 | AIR FRANCE ABJ-PAR | Travel | -385,000 FCFA",
        "2026-10-15 | YANGO RIDE AIRPORT | Transport | -8,500 FCFA",
        "2026-10-18 | ENEO CAMEROUN ELECTRICITY | Utilities | -18,450 FCFA",
        "2026-10-19 | ORANGE FIBER INTERNET | Utilities | -25,000 FCFA",
        "2026-10-21 | AMZN MKTP*2K91X | Shopping | -42,000 FCFA (USB-C Hub & Desk Lamp)",
        "2026-10-24 | CANAL PLUS HORIZON | Entertainment | -12,500 FCFA",
    ],
    [
        "=== FEES & NOTICES ===",
        "Foreign Currency Policy: International card FX surcharge is 2.5% on non-XOF purchases.",
        "ATM Network Policy: ATM cash withdrawal fee outside CEMAC/UEMOA zone is 3,500 FCFA per withdrawal.",
        "Overdraft Notice: Standard monthly account maintenance fee is 2,000 FCFA (waived above 300,000 FCFA balance).",
        "Customer Support: Disputes must be submitted within 30 days citing the exact transaction date and merchant code.",
    ],
]

EVAL_CASES = [
    {
        "label": "Q1 (Flight Spend)",
        "query": "How much did I spend on flights or airline tickets?",
        "required_terms": ["AIR FRANCE", "385,000"],
    },
    {
        "label": "Q2 (Abroad ATM & FX Fees)",
        "query": "What is the fee for using an ATM abroad and foreign currency surcharge?",
        "required_terms": ["3,500", "2.5%"],
    },
    {
        "label": "Q3 (Ambiguous Merchant Code)",
        "query": "Which purchase was for a desk lamp or computer accessory?",
        "required_terms": ["AMZN MKTP*2K91X", "42,000"],
    },
]


def _escape_pdf_text(value: str) -> str:
    ascii_safe = value.encode("latin-1", errors="replace").decode("latin-1")
    return ascii_safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_multipage_pdf(pages: list[list[str]]) -> bytes:
    """Create a valid PDF 1.4 binary document with clean selectable text per line."""
    objects: dict[int, bytes] = {}
    num_pages = len(pages)
    font_obj_id = 3 + num_pages * 2

    page_ids: list[int] = []
    for idx, lines in enumerate(pages):
        page_id = 3 + idx * 2
        content_id = page_id + 1
        page_ids.append(page_id)

        stream_cmds = ["BT", "/F1 10 Tf", "50 750 Td", "14 TL"]
        for line_idx, line in enumerate(lines):
            escaped = _escape_pdf_text(line)
            if line_idx == 0:
                stream_cmds.append(f"({escaped}) Tj")
            else:
                stream_cmds.append(f"T* ({escaped}) Tj")
        stream_cmds.append("ET")
        stream_bytes = "\n".join(stream_cmds).encode("latin-1")

        objects[page_id] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 {font_obj_id} 0 R >> >> "
            f"/Contents {content_id} 0 R >>"
        ).encode("ascii")
        objects[content_id] = (
            f"<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream"
        )

    kids_str = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[2] = f"<< /Type /Pages /Kids [ {kids_str} ] /Count {num_pages} >>".encode("ascii")
    objects[font_obj_id] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"

    out = bytearray(b"%PDF-1.4\n")
    offsets: dict[int, int] = {}
    max_id = font_obj_id
    for obj_id in range(1, max_id + 1):
        offsets[obj_id] = len(out)
        out.extend(f"{obj_id} 0 obj\n".encode("ascii"))
        out.extend(objects[obj_id])
        out.extend(b"\nendobj\n")

    xref_offset = len(out)
    out.extend(f"xref\n0 {max_id + 1}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for obj_id in range(1, max_id + 1):
        out.extend(f"{offsets[obj_id]:010d} 00000 n \n".encode("ascii"))

    out.extend(
        f"trailer\n<< /Size {max_id + 1} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return bytes(out)


def _rank_chunks(
    query_vec: list[float],
    chunks: list[TextChunk],
    chunk_vecs: list[list[float]],
) -> list[tuple[float, TextChunk]]:
    scored = [
        (cosine_similarity(query_vec, c_vec), chunk)
        for chunk, c_vec in zip(chunks, chunk_vecs)
    ]
    scored.sort(key=lambda item: item[0], reverse=True)
    return scored


def _has_all_terms(chunk_text: str, terms: list[str]) -> bool:
    upper = chunk_text.upper()
    return all(term.upper() in upper for term in terms)


async def main() -> None:
    if not settings.GOOGLE_GENERATIVE_AI_API_KEY:
        raise SystemExit("GOOGLE_GENERATIVE_AI_API_KEY is not set.")

    pdf_bytes = build_multipage_pdf(STATEMENT_PAGES)
    extracted = extract_statement_text("sample_october_statement.pdf", pdf_bytes)
    print(f"Generated valid PDF: {len(pdf_bytes)} bytes | Extracted text: {len(extracted)} chars across 3 pages")

    chunks_a = chunk_fixed_chars(extracted, chunk_size=220, overlap=0)
    chunks_b = chunk_structured_lines(extracted, max_chars=500, overlap_lines=2)
    print(f"Strategy A (Fixed 220 chars, 0 overlap): {len(chunks_a)} chunks")
    print(f"Strategy B (Structured lines, 2-line overlap): {len(chunks_b)} chunks\n")

    texts_to_embed = [c.text for c in chunks_a] + [c.text for c in chunks_b] + [
        case["query"] for case in EVAL_CASES
    ]
    all_vecs = await embed_texts(texts_to_embed)

    vecs_a = all_vecs[: len(chunks_a)]
    vecs_b = all_vecs[len(chunks_a) : len(chunks_a) + len(chunks_b)]
    q_vecs = all_vecs[len(chunks_a) + len(chunks_b) :]

    intact1_a = hit3_a = 0
    intact1_b = hit3_b = 0

    for case, q_vec in zip(EVAL_CASES, q_vecs):
        ranked_a = _rank_chunks(q_vec, chunks_a, vecs_a)
        ranked_b = _rank_chunks(q_vec, chunks_b, vecs_b)
        terms = case["required_terms"]

        top1_a_ok = _has_all_terms(ranked_a[0][1].text, terms)
        top3_a_ok = any(_has_all_terms(c.text, terms) for _, c in ranked_a[:3])
        top1_b_ok = _has_all_terms(ranked_b[0][1].text, terms)
        top3_b_ok = any(_has_all_terms(c.text, terms) for _, c in ranked_b[:3])

        intact1_a += int(top1_a_ok)
        hit3_a += int(top3_a_ok)
        intact1_b += int(top1_b_ok)
        hit3_b += int(top3_b_ok)

        print(f"=== {case['label']}: {case['query']} ===")
        print(f"  Required together in 1 chunk: {terms}")
        print(f"  Strategy A Top-1 (score={ranked_a[0][0]:.4f}, intact={top1_a_ok}, hit@3={top3_a_ok}):")
        print(f"    {ranked_a[0][1].text!r}")
        print(f"  Strategy B Top-1 (score={ranked_b[0][0]:.4f}, intact={top1_b_ok}, hit@3={top3_b_ok}):")
        print(f"    {ranked_b[0][1].text!r}\n")

    n = len(EVAL_CASES)
    print("=== CHUNKING EVALUATION SCORECARD ===")
    print(f"Strategy A (Fixed 220 chars, no overlap): Intact@1 = {intact1_a}/{n} | Hit@3 = {hit3_a}/{n}")
    print(f"Strategy B (Structured lines + overlap):  Intact@1 = {intact1_b}/{n} | Hit@3 = {hit3_b}/{n}")


if __name__ == "__main__":
    asyncio.run(main())
