import json
import urllib.request

req = urllib.request.Request("http://127.0.0.1:8000/system/health", method="GET")
try:
    res = urllib.request.urlopen(req)
    print("Health:", res.read().decode())
except Exception as e:
    print("Error:", e)
