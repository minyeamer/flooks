"""공개 예제에 수량 카드를 추가한다. --apply를 지정할 때만 저장한다."""
import argparse
import json
import os
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    port = int(os.environ.get("FLOOKS_PORT", "5740"))
    root = f"http://127.0.0.1:{port}/api/v1"
    headers = {"Authorization": "Bearer " + os.environ["FLOOKS_API_TOKEN"]}
    with urlopen(Request(root + "/dashboards/sales_summary", headers=headers), timeout=15) as r:
        headers["If-Match"] = r.headers["ETag"]
    operations = [
        {
            "action": "create",
            "resource": "chart",
            "data": {
                "id": "quantity_card",
                "type": "scorecard",
                "metric": "sku_quantity",
                "dataset": "sales",
                "style": {"padding": 8, "valueSize": 26},
            },
        },
        {
            "action": "addPanel",
            "dashboard": "sales_summary",
            "data": {"chart": "quantity_card", "x": 310, "y": 100, "width": 250, "height": 90},
        },
    ]
    headers["Content-Type"] = "application/json"
    body = json.dumps({"operations": operations, "dryRun": not args.apply}).encode()
    with urlopen(Request(root + "/batch", body, headers), timeout=15) as r:
        print(json.load(r))


if __name__ == "__main__":
    try:
        main()
    except HTTPError as exc:
        raise SystemExit(f"HTTP {exc.code}: {exc.read().decode()}") from exc
