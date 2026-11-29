"""Survival rate of each of the 32 starting pieces, per ECO family and Elo bracket.

Unlike aggregate.py, this needs to know WHICH piece was captured, so it replays every game
with python-chess (a few minutes on 100k games, spread over all cores). Output:
web/public/data/piece_survival.json, one row per (ECO family, Elo bracket):

    {"opening_family": "Sicilian Defense", "elo_bracket": 1400, "games": 1234,
     "captured": [32 ints], "capture_move_sum": [32 ints]}

Index i is the piece that started on ORIGINS[i] (a1..h1, a2..h2, a7..h7, a8..h8). A pawn that
promotes keeps its identity. Survival = 1 - captured / games; capture_move_sum / captured is
the average move number on which that piece is taken.

    uv run survival.py ../New_Sampling.zip
"""

import argparse
import json
from multiprocessing import Pool
from pathlib import Path

import chess
import polars as pl

from aggregate import load_games, with_common_columns

ORIGINS = [*range(0, 16), *range(48, 64)]  # python-chess square indices: a1=0 ... h8=63
SLOT = {sq: i for i, sq in enumerate(ORIGINS)}


def replay(moves: str) -> list[tuple[int, int]] | None:
    """(origin slot, full move number) for every capture in the game; None if the SAN won't parse."""
    board = chess.Board()
    owner: list[int | None] = [SLOT.get(sq) for sq in range(64)]  # which starting piece is on each square
    out = []
    try:
        for san in moves.split():
            move = board.parse_san(san)
            if board.is_capture(move):
                taken = move.to_square
                if board.is_en_passant(move):
                    taken = move.to_square + (-8 if board.turn == chess.WHITE else 8)
                out.append((owner[taken], board.fullmove_number))
                owner[taken] = None
            if board.is_castling(move):
                rank = chess.square_rank(move.from_square)
                kingside = chess.square_file(move.to_square) > chess.square_file(move.from_square)
                r_from, r_to = (chess.square(7, rank), chess.square(5, rank)) if kingside else (chess.square(0, rank), chess.square(3, rank))
                owner[r_to], owner[r_from] = owner[r_from], None
            owner[move.to_square], owner[move.from_square] = owner[move.from_square], None
            board.push(move)
    except ValueError:
        return None
    return out


def work(chunk: list[tuple[str, int, str]]) -> dict[tuple[str, int], list]:
    acc: dict[tuple[str, int], list] = {}
    for family, bracket, moves in chunk:
        caps = replay(moves or "")
        if caps is None:
            continue
        a = acc.setdefault((family, bracket), [0, [0] * 32, [0] * 32])
        a[0] += 1
        for slot, move_no in caps:
            a[1][slot] += 1
            a[2][slot] += move_no
    return acc


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("games", type=Path)
    ap.add_argument("--out", type=Path, default=Path("../web/public/data/piece_survival.json"))
    args = ap.parse_args()

    df = with_common_columns(load_games(args.games)).select("eco_family", "elo_bracket", "moves").collect()
    rows = list(zip(df["eco_family"].to_list(), df["elo_bracket"].to_list(), df["moves"].to_list()))
    chunks = [rows[i : i + 2000] for i in range(0, len(rows), 2000)]
    total: dict[tuple[str, int], list] = {}
    with Pool() as pool:
        for part in pool.imap_unordered(work, chunks):
            for b, (g, c, s) in part.items():
                t = total.setdefault(b, [0, [0] * 32, [0] * 32])
                t[0] += g
                t[1] = [x + y for x, y in zip(t[1], c)]
                t[2] = [x + y for x, y in zip(t[2], s)]
    out = [
        {"opening_family": f, "elo_bracket": b, "games": g, "captured": c, "capture_move_sum": s}
        for (f, b), (g, c, s) in sorted(total.items())
    ]
    args.out.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {args.out} ({sum(r['games'] for r in out):,} games, {args.out.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
