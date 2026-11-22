"""Export the URLs submitted through the partner form from Cloudflare KV."""
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


def submitted_urls(token, account, namespace):
    if not all(re.fullmatch(r"[a-f0-9]{32}", value or "") for value in (account, namespace)):
        raise ValueError("Cloudflare account and KV namespace IDs are required.")
    endpoint = f"https://api.cloudflare.com/client/v4/accounts/{account}/storage/kv/namespaces/{namespace}/keys"
    urls = []
    cursor = ""
    while True:
        query = urlencode({"prefix": "submission:", "limit": 100, **({"cursor": cursor} if cursor else {})})
        request = Request(f"{endpoint}?{query}", headers={"Authorization": f"Bearer {token}"})
        with urlopen(request, timeout=15) as response:
            payload = json.load(response)
        if not payload.get("success"):
            raise ValueError("Unable to list partner submissions in Cloudflare KV.")
        for row in payload["result"]:
            url = (row.get("metadata") or {}).get("url")
            if isinstance(url, str):
                urls.append(url)
        next_cursor = (payload.get("result_info") or {}).get("cursor")
        if not next_cursor or next_cursor == cursor:
            return list(dict.fromkeys(urls))
        cursor = next_cursor


if __name__ == "__main__":
    token = os.getenv("KV_TOKEN")
    urls = submitted_urls(token, os.getenv("KV_ACCOUNT"), os.getenv("KV_NAMESPACE")) if token else []
    Path(sys.argv[1]).write_text(json.dumps(urls), encoding="utf-8")
