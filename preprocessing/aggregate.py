"""Turn a games table into small JSON files for the web app.

Each output file feeds one (or more) tabs in web/src/tabs/. Keep them small --
they're committed to git and shipped to GitHub Pages as-is.

The input is either the Parquet written by extract.py or the group's sampled
CSV (New_Sampling.zip at the repo root, or the unzipped .csv).

Usage:
    uv run aggregate.py ../New_Sampling.zip --out ../web/public/data
    uv run aggregate.py ../data/interim/games.parquet --out ../web/public/data
"""

import argparse
import io
import json
import zipfile
from multiprocessing import Pool
from pathlib import Path

import polars as pl

from extract import time_class
from openings import opening_name

ELO_BIN = 200
# "Opening names" drill-down (openings_by_name): a name needs this many games to get its own
# row, and a family with fewer such names is split by variation instead.
NAME_MIN_GAMES = 30
NAME_SPLIT = 4
MOVES_BIN = 5  # game length bin width, in full moves

# The ECO groups and families the group settled on, read from the CSV at the repo root (Baran's,
# kept as the single source of truth: don't edit the ranges here). Each family has one or more
# ECO ranges, both ends inclusive; together they cover A00-E99 with no overlap.
ECO_GROUPS_CSV = Path(__file__).resolve().parent.parent / "opening_groups_by_eco.csv"


def read_eco_families(path: Path = ECO_GROUPS_CSV) -> list[tuple[str, str, list[tuple[str, str]]]]:
    """(group, family, [(lo, hi), ...]) per CSV row, in CSV order, skipping the TOTAL row."""
    families = []
    for row in pl.read_csv(path).iter_rows(named=True):
        if not row["Group"]:
            continue
        ranges = []
        for part in row["ECO Codes"].split(","):
            lo, _, hi = part.strip().partition("-")
            ranges.append((lo, hi or lo))
        families.append((row["Group"], row["Opening Family"], ranges))
    return families


ECO_FAMILIES = read_eco_families()
ECO_ORDER = {family: i for i, (_, family, _) in enumerate(ECO_FAMILIES)}


def read_sample_csv(path: Path) -> pl.DataFrame:
    """Read the sampled CSV (optionally zipped) and rename it to extract.py's schema.

    The CSV has no Opening header, so the opening is named from the moves.
    """
    if path.suffix == ".zip":
        with zipfile.ZipFile(path) as zf:
            (name,) = [n for n in zf.namelist() if n.endswith(".csv")]
            raw = pl.read_csv(io.BytesIO(zf.read(name)))
    else:
        raw = pl.read_csv(path)

    with Pool() as pool:
        openings = pool.map(opening_name, raw["Moves"], chunksize=1000)

    return raw.select(
        game_id=pl.col("GameID"),
        time_class=pl.col("TimeControl").map_elements(time_class, return_dtype=pl.String),
        utc_date=pl.col("UTCDate"),
        white_elo=pl.col("WhiteElo").cast(pl.Int16),
        black_elo=pl.col("BlackElo").cast(pl.Int16),
        result=pl.col("Result"),
        eco=pl.col("ECO"),
        opening=pl.Series(openings, dtype=pl.String),
        time_control=pl.col("TimeControl"),
        termination=pl.col("Termination"),
        num_plies=pl.col("Moves").str.count_matches(r"\S+").cast(pl.Int16),
        moves=pl.col("Moves"),
    )


def load_games(path: Path) -> pl.LazyFrame:
    if path.suffix == ".parquet":
        return pl.scan_parquet(path)
    return read_sample_csv(path).lazy()


def with_common_columns(games: pl.LazyFrame) -> pl.LazyFrame:
    avg_elo = (pl.col("white_elo").cast(pl.Int32) + pl.col("black_elo")) // 2
    return games.with_columns(
        elo_bracket=(avg_elo // ELO_BIN * ELO_BIN).clip(600, 2800),
        # "Sicilian Defense: Najdorf Variation, English Attack" -> "Sicilian Defense"
        opening_family=pl.col("opening").str.split(":").list.first().str.strip_chars(),
        # The group's ECO grouping (ECO_FAMILIES); null for a game without a valid ECO code.
        eco_group=eco_family(0),
        eco_family=eco_family(1),
        # Sorts families in CSV order, which keeps each group's families together.
        eco_order=eco_family(1).replace_strict(ECO_ORDER, default=None, return_dtype=pl.Int32),
        white_win=pl.col("result") == "1-0",
        draw=pl.col("result") == "1/2-1/2",
        black_win=pl.col("result") == "0-1",
    )


def result_counts() -> list[pl.Expr]:
    return [
        pl.len().alias("games"),
        pl.col("white_win").sum().alias("white"),
        pl.col("draw").sum().alias("draw"),
        pl.col("black_win").sum().alias("black"),
    ]


def results_by_elo(games: pl.LazyFrame) -> pl.DataFrame:
    return (
        games.group_by("elo_bracket", "time_class")
        .agg(result_counts())
        .sort("elo_bracket", "time_class")
        .collect()
    )


def openings_by_name(games: pl.LazyFrame) -> pl.DataFrame:
    """The openings inside each ECO family, for the app's "Opening names" drill-down.

    A row is (group, family, opening_family = the name, elo_bracket) with result counts. The
    name is Lichess's opening name before the ":", except in families that would get fewer than
    NAME_SPLIT such names (Sicilian, Caro-Kann, Ruy Lopez, ...): there it goes down to the
    variation ("Sicilian Defense: Alapin Variation"). Names with fewer than NAME_MIN_GAMES games
    are pooled as "Other lines", so a family's names add up to the family.
    """
    games = games.drop_nulls("eco_family")
    big = (
        games.group_by("eco_family", "opening_family").len()
        .filter(pl.col("len") >= NAME_MIN_GAMES)
        .group_by("eco_family").agg(n=pl.len())
    )
    named = (
        games.join(big, on="eco_family", how="left")
        .with_columns(
            name=pl.when(pl.col("n").fill_null(0) < NAME_SPLIT)
            .then(pl.col("opening").str.split(",").list.first().str.strip_chars())
            .otherwise(pl.col("opening_family"))
        )
    )
    counts = named.group_by("eco_family", "name").len()
    return (
        named.join(counts, on=["eco_family", "name"])
        .with_columns(name=pl.when(pl.col("len") >= NAME_MIN_GAMES).then(pl.col("name")).otherwise(pl.lit("Other lines")))
        .group_by("eco_order", "eco_group", "eco_family", "name", "elo_bracket")
        .agg(result_counts())
        .rename({"eco_group": "group", "eco_family": "family", "name": "opening_family"})
        .sort("eco_order", "opening_family", "elo_bracket")
        .drop("eco_order")
        .collect()
    )


def eco_family(column: int) -> pl.Expr:
    """The ECO_FAMILIES entry at `column` (0 = group, 1 = family) for each game's ECO code."""
    in_ranges = lambda ranges: pl.any_horizontal(pl.col("eco").is_between(pl.lit(lo), pl.lit(hi)) for lo, hi in ranges)
    return pl.coalesce(pl.when(in_ranges(entry[2])).then(pl.lit(entry[column])) for entry in ECO_FAMILIES)


def openings_by_eco(games: pl.LazyFrame) -> pl.DataFrame:
    """Results per ECO family (in a column named opening_family, as in openings_by_name, so the
    app reads both alike), plus each family's group. Games without a valid ECO code are dropped."""
    unmatched = games.filter(pl.col("eco_family").is_null()).select(pl.len()).collect().item()
    if unmatched:
        print(f"{unmatched:,} games have no ECO code in {ECO_GROUPS_CSV.name}, left out of the ECO views")
    return (
        games.drop("opening_family")
        .rename({"eco_group": "group", "eco_family": "opening_family"})
        .drop_nulls("opening_family")
        .group_by("eco_order", "group", "opening_family", "elo_bracket")
        .agg(result_counts())
        .sort("eco_order", "elo_bracket")
        .drop("eco_order")
        .collect()
    )


def game_endings(games: pl.LazyFrame) -> pl.DataFrame:
    """How games end, by game length, Elo bracket and opening.

    The opening is the ECO family (ECO_FAMILIES), which covers every code, so each view's totals
    stay complete. Rows come in CSV order, which the app keeps for the opening panel.

    The dump's "Normal" termination covers mates, resignations and draws, so they are
    told apart here: a decisive game that doesn't end on "#" was resigned.
    """
    full_moves = (pl.col("num_plies") + 1) // 2
    return (
        # Dropped: the full dump's few aborted or rule-breaking games ("Abandoned", ...).
        games.filter(pl.col("termination").is_in(["Normal", "Time forfeit", "Insufficient material"]))
        .with_columns(
            # Not capped: the app's axis ends at the longest game, so no open "100+" bin.
            moves_bin=full_moves // MOVES_BIN * MOVES_BIN,
            opening=pl.col("eco_family"),
            # Lichess's "Insufficient material" termination is a flag fall against a
            # side that can't mate (scored a draw), so it's a time forfeit too.
            ending=pl.when(pl.col("termination") != "Normal")
            .then(pl.lit("Time forfeit"))
            .when(pl.col("draw"))
            .then(pl.lit("Draw"))
            .when(pl.col("moves").str.strip_chars().str.ends_with("#"))
            .then(pl.lit("Checkmate"))
            .otherwise(pl.lit("Resignation")),
        )
        .drop_nulls("opening")
        .group_by("eco_order", "elo_bracket", "opening", "moves_bin", "ending")
        .agg(games=pl.len())
        .rename({"moves_bin": "moves"})
        .sort("eco_order", "elo_bracket", "moves", "ending")
        .drop("eco_order")
        .collect()
    )


SQUARES = [f"{f}{r}" for r in "12345678" for f in "abcdefgh"]  # a1, b1, ..., h8


def parsed_moves(games: pl.LazyFrame, *extra: str) -> pl.LazyFrame:
    """One row per move, parsed straight from SAN (no board replay needed).

    The destination is the last square in the token; castling is mapped to the king's
    target square. `extra` names game columns to carry along.
    """
    return (
        games.with_row_index("gid")
        .select("gid", "elo_bracket", *extra, san=pl.col("moves").str.split(" "))
        .explode("san")
        .filter(pl.col("san").is_not_null() & (pl.col("san") != ""))
        .with_columns(ply=pl.int_range(pl.len()).over("gid"))
        .with_columns(
            side=pl.when(pl.col("ply") % 2 == 0).then(pl.lit("white")).otherwise(pl.lit("black")),
            piece=pl.when(pl.col("san").str.starts_with("O-O"))
            .then(pl.lit("K"))
            .when(pl.col("san").str.slice(0, 1).is_in(["N", "B", "R", "Q", "K"]))
            .then(pl.col("san").str.slice(0, 1))
            .otherwise(pl.lit("P")),
            square=pl.col("san").str.extract(r"([a-h][1-8])(?:=[NBRQ])?[+#]?$", 1),
        )
        .with_columns(
            square=pl.when(pl.col("san").str.starts_with("O-O-O"))
            .then(pl.when(pl.col("side") == "white").then(pl.lit("c1")).otherwise(pl.lit("c8")))
            .when(pl.col("san").str.starts_with("O-O"))
            .then(pl.when(pl.col("side") == "white").then(pl.lit("g1")).otherwise(pl.lit("g8")))
            .otherwise(pl.col("square"))
        )
        .filter(pl.col("square").is_not_null())
    )


def square_rows(counts: pl.DataFrame, key: list[str]) -> pl.DataFrame:
    """Turn (key, square, count) rows into one row per key with a 64-long `counts` list.

    The list is in SQUARES order; one row per square would be ~10x larger.
    """
    squares = pl.DataFrame({"square": SQUARES, "idx": range(len(SQUARES))})
    return (
        counts.select(key).unique()
        .join(squares, how="cross")
        .join(counts, on=[*key, "square"], how="left")
        .sort("idx")
        .group_by(key, maintain_order=True)
        .agg(counts=pl.col("count").fill_null(0))
        .sort(key)
    )


def square_heatmap(games: pl.LazyFrame, by: str | None = None) -> pl.DataFrame:
    """Destination square of every move, split by side, piece and Elo bracket.

    With `by`, that column is one more key (e.g. eco_family; games where it is null are dropped).
    """
    extra = [by] if by else []
    key = [*extra, "side", "piece", "elo_bracket"]
    if by:
        games = games.drop_nulls(by)
    counts = parsed_moves(games, *extra).group_by(*key, "square").agg(count=pl.len()).collect()
    return square_rows(counts, key)


def square_events(games: pl.LazyFrame) -> pl.DataFrame:
    """What happens on each square: captures, checks and checkmates.

    Same shape as square_heatmap, with `metric` as one more key. `side` and `piece` always
    describe the move: for a capture or check, `square` is where that piece landed. For a
    checkmate, `square` is where the mated king stood, which is the more telling place.
    A king only moves by a king move or castling, so its last such move (or its starting
    square) gives that without replaying the board.
    """
    key = ["metric", "side", "piece", "elo_bracket"]
    moves = parsed_moves(games).cache()
    captures = moves.filter(pl.col("san").str.contains("x", literal=True)).with_columns(metric=pl.lit("captures"))
    checks = moves.filter(pl.col("san").str.contains(r"[+#]$")).with_columns(metric=pl.lit("checks"))

    king_moves = (
        moves.filter(pl.col("piece") == "K")
        .group_by("gid", "side")
        .agg(king_square=pl.col("square").sort_by("ply").last())
    )
    mates = (
        moves.filter(pl.col("san").str.ends_with("#"))
        .with_columns(
            metric=pl.lit("mates"),
            mated_side=pl.when(pl.col("side") == "white").then(pl.lit("black")).otherwise(pl.lit("white")),
        )
        .join(king_moves, left_on=["gid", "mated_side"], right_on=["gid", "side"], how="left")
        .with_columns(
            square=pl.col("king_square").fill_null(
                pl.when(pl.col("mated_side") == "white").then(pl.lit("e1")).otherwise(pl.lit("e8"))
            )
        )
    )
    columns = [*key, "square"]
    counts = (
        pl.concat([captures.select(columns), checks.select(columns), mates.select(columns)])
        .group_by(columns)
        .agg(count=pl.len())
        .collect()
    )
    return square_rows(counts, key)


def habits(games: pl.LazyFrame) -> pl.DataFrame:
    """Small "habits" per ECO family and Elo bracket, all read from the SAN without a board replay.

    One row per (opening_family, elo_bracket), each metric a [numerator, denominator] pair, so
    the app can add up any mix of brackets and openings before dividing.
    Shares (never_castled, checkmate, ...) are num/den; means (castle_move, avg_moves) are
    sum/count. Per-side metrics count each player of a game once.
    """
    key = ["opening_family", "elo_bracket"]
    g = games.select(
        pl.col("eco_family").alias("opening_family"),
        "elo_bracket",
        san=pl.col("moves").str.split(" ").list.eval(pl.element().filter(pl.element() != "")),
    )
    own = pl.concat([
        g.select(*key, san=pl.col("san").list.gather_every(2)),
        g.select(*key, san=pl.col("san").list.gather_every(2, offset=1)),
    ])
    castle = pl.element().str.starts_with("O-O")
    sides = own.with_columns(
        castled=pl.col("san").list.eval(castle).list.any(),
        long_castle=pl.col("san").list.eval(pl.element().str.starts_with("O-O-O")).list.any(),
        castle_move=pl.col("san").list.eval(castle).list.arg_max() + 1,
        early_queen=pl.col("san").list.head(5).list.eval(pl.element().str.starts_with("Q")).list.any(),
        promotions=pl.col("san").list.eval(pl.element().str.contains("=", literal=True)).list.sum(),
        under=pl.col("san").list.eval(pl.element().str.contains("=[NBR]")).list.sum(),
    )
    n_sides = pl.len()
    per_side = sides.group_by(key).agg(
        pl.struct(num=(~pl.col("castled")).sum(), den=n_sides).alias("never_castled"),
        pl.struct(num=pl.col("long_castle").sum(), den=n_sides).alias("castled_long"),
        pl.struct(num=pl.col("castle_move").filter(pl.col("castled")).sum(), den=pl.col("castled").sum()).alias("castle_move"),
        pl.struct(num=pl.col("early_queen").sum(), den=n_sides).alias("early_queen"),
        pl.struct(num=pl.col("under").sum(), den=pl.col("promotions").sum()).alias("underpromotion"),
    )

    last = pl.col("san").list.last()
    mate = last.str.ends_with("#")
    # Pawn mates have no piece letter ("exf7#"), so P is whatever isn't a piece move.
    mater = pl.when(last.str.slice(0, 1).is_in(list("QRBNK"))).then(last.str.slice(0, 1)).otherwise(pl.lit("P"))
    per_game = g.with_columns(plies=pl.col("san").list.len(), mate=mate, mater=mater).group_by(key).agg(
        pl.struct(num=pl.col("mate").sum(), den=pl.len()).alias("checkmate"),
        # Scholar's-mate style: the queen mates on f7/f2 within the first 8 moves.
        pl.struct(num=(last.str.contains(r"^Q[a-h1-8]?x?f[27]#$") & (pl.col("plies") <= 15)).sum(), den=pl.len()).alias("scholars_mate"),
        pl.struct(num=(pl.col("plies") / 2).sum(), den=pl.len()).alias("avg_moves"),
        *[
            pl.struct(num=(pl.col("mate") & (pl.col("mater") == p)).sum(), den=pl.col("mate").sum()).alias(f"mate_by_{p}")
            for p in "QRBNPK"
        ],
    )
    side_metrics = ["never_castled", "castled_long", "castle_move", "early_queen", "underpromotion"]
    game_metrics = ["checkmate", "scholars_mate", "avg_moves", *[f"mate_by_{p}" for p in "QRBNPK"]]
    long = pl.concat([
        per_side.unpivot(side_metrics, index=key, variable_name="metric"),
        per_game.unpivot(game_metrics, index=key, variable_name="metric"),
    ], how="vertical_relaxed")
    return (
        long.with_columns(value=pl.concat_list(pl.col("value").struct.field("num").round(0).cast(pl.Int64), pl.col("value").struct.field("den").cast(pl.Int64)))
        .collect()
        .pivot("metric", index=key, values="value")
        .sort(key)
    )


def write_nested_names(df: pl.DataFrame, path: Path) -> None:
    """openings_by_name, nested so the long family and group names appear once:
    [{"group", "family", "names": {name: [[elo_bracket, games, white, draw, black], ...]}}]"""
    out: list[dict] = []
    for r in df.iter_rows(named=True):
        if not out or out[-1]["family"] != r["family"]:
            out.append({"group": r["group"], "family": r["family"], "names": {}})
        cells = [r[k] for k in ("elo_bracket", "games", "white", "draw", "black")]
        out[-1]["names"].setdefault(r["opening_family"], []).append(cells)
    path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print(f"wrote {path} ({len(df):,} rows, {path.stat().st_size / 1024:.1f} KB)")


def write_json(df: pl.DataFrame, path: Path) -> None:
    path.write_text(json.dumps(df.to_dicts(), separators=(",", ":")))
    print(f"wrote {path} ({len(df):,} rows, {path.stat().st_size / 1024:.1f} KB)")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("games", type=Path, help="Parquet from extract.py, or the sampled .csv/.zip")
    ap.add_argument("--out", type=Path, default=Path("../web/public/data"))
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    games = with_common_columns(load_games(args.games)).cache()
    write_json(results_by_elo(games), args.out / "results_by_elo.json")
    write_nested_names(openings_by_name(games), args.out / "openings_by_name.json")
    write_json(openings_by_eco(games), args.out / "openings_by_eco.json")
    write_json(square_heatmap(games), args.out / "square_heatmap.json")
    # The board for single openings, picked in the app; "All openings" uses the file above.
    write_json(
        square_heatmap(games, by="eco_family").rename({"eco_family": "opening_family"}),
        args.out / "square_heatmap_openings.json",
    )
    write_json(square_events(games), args.out / "square_events.json")
    write_json(game_endings(games), args.out / "game_endings.json")
    write_json(habits(games), args.out / "habits.json")

    meta = games.select(
        games=pl.len(),
        first_date=pl.col("utc_date").min(),
        last_date=pl.col("utc_date").max(),
        time_controls=pl.col("time_control").unique().sort().implode(),
    ).collect()
    # The app lists these before (and without) loading square_heatmap_openings.json:
    # [{"group": "After e4 e5", "items": ["Italian Game", ...]}, ...], in CSV order.
    eco_groups: dict[str, list[str]] = {}
    for group, family, _ in ECO_FAMILIES:
        eco_groups.setdefault(group, []).append(family)
    board_openings = [{"group": g, "items": items} for g, items in eco_groups.items()]
    (args.out / "meta.json").write_text(json.dumps({**meta.to_dicts()[0], "board_openings": board_openings}))
    print(f"wrote {args.out / 'meta.json'}")


if __name__ == "__main__":
    main()
