import re, sys
import httpx

key = re.search(r"MEDASSIST_API_KEY=(.*)", open(".env").read()).group(1).strip()
query = " ".join(sys.argv[1:])
r = httpx.post("http://127.0.0.1:8000/webhook/knowledge-search",
               headers={"X-MedAssist-Key": key}, timeout=60,
               json={"query": query, "language": "en",
                     "filters": {"organization": None, "topic": None, "year_from": None}, "top_k": 3}).json()
for x in r.get("results", []):
    s = x["source"]
    print(f"--- score {x['score']}  |  {s['title']}  |  page {s['page']}")
    print(x["text"][:1200].replace("\n", " "))
    print()
if not r.get("results"):
    print("No reliable passage found.")
