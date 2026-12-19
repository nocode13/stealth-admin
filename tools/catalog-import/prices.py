"""Прайс → `public/catalog-import/prices.json` для вкладки «Опт → себестоимость» на странице импорта.

Только читает Excel: в API не ходит, Claude и rembg не нужны (хватает `openpyxl`). Цены в систему пишет
страница, под сессией SUPER_ADMIN, как и approve.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from excel import collapse_rows, load_price

HERE = Path(__file__).resolve().parent
DEFAULT_OUT = HERE.parent.parent / "public" / "catalog-import"


def main() -> None:
    parser = argparse.ArgumentParser(description="Прайс .xlsx → prices.json для переоценки на /catalog-import")
    parser.add_argument("--excel", required=True, help="прайс .xlsx")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="куда писать (по умолчанию public/catalog-import)")
    args = parser.parse_args()

    excel_path = Path(args.excel).expanduser().resolve()
    price = load_price(excel_path)
    codes = {code: collapse_rows(rows)[0] for code, rows in sorted(price.items())}

    out_root = Path(args.out).expanduser().resolve()
    out_root.mkdir(parents=True, exist_ok=True)
    path = out_root / "prices.json"
    tmp = path.with_suffix(".tmp")
    data = {"createdAt": time.strftime("%Y-%m-%dT%H:%M:%S"), "source": excel_path.name, "codes": codes}
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)

    with_wholesale = sum(1 for rows in codes.values() if any(r["wholesaleUsd"] is not None for r in rows))
    print(f"Прайс: {len(codes)} кодов, с оптом {with_wholesale}, без опта {len(codes) - with_wholesale}")
    print(f"Готово: {path}")


if __name__ == "__main__":
    main()
