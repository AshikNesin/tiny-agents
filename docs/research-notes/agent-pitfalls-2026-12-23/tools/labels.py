"""Hand-curated labels. Each class lists commit SHAs (8 hex) that the reader judged to be an instance,
after reading the subject, body and (where the body was empty) the changeset. A commit may sit in several classes."""
# Regex tier-A hits that are NOT corrections (features, evidence screenshots, docs of features, "Fix issue" as a feature name...)
FALSE_POSITIVE = """0e9cb424 396e1918 4dedc4dd a27e20ec 06a27904 8869cbb8 36ee65d6 f8714a62 a5c2866b cb002c62 e14336c5
06136a53 371f074e e9305bdd 0e531262 aa78145f cff6720b 45876614 840b51f5 f7d2332b 8ef97c37 487ea8ef 3dfacfcd f43cb808
5acfd963 a5622d14""".split()

CLASSES = {
"A stale tests, goldens, fixtures and journeys left behind by a product change": """
6e9cec41 81eeb1b6 1bc7e458 3026259b 879de1db 3f8ffc2d 41a25746 33bd40c0 c3f14635 d63d71b4 531a821d ccfb81cc 5a711bfb
48b4bf3c b9e0ad8c 4ed08e43 37615ead 9cce6a70 98262274 fb18b2f6 e6637d3f e709db69 4d950caa 8f45aa0d 916e64e4 01f1dd9b
ffb8c447 57748646 57369310 bbc9a594 2bba6f93 3b2f1e46 b2175fa5 cdc74ab7 f21e32b0 4a08ef17 81a56ff5 1d08643e 021fbf78
f16bc5f3 5a317fb6 dbf80b01 6821d9ee f1da21a6""",
"B flaky, slow or order-dependent tests": """
dbf80b01 21b45096 5834ce62 8280e292 b3b9790f df8e704c eafaa330 4487f4d0 2a518fef c19a2a78 836915a0 22e37cdb c69d75a6
71973eef 190dedeb afa09416 067e9dc5 2270c838 fbd8ec06 68b39cf9 6b329054 4ec45946 dbe637ca 55c8548a 0d076709 1d8b5e3c
cc8d6e5c 5a711bfb d53904c9 66ec4aee ca13a113 a228b211 efb249ff 7462e5b1 5f4532bf 9dfba612 46d58a6f a6804775 a58f6bd5
cdc74ab7 8d766365 63c72406 8ade16fa 70ccc1a4 0534477d 624c0bda 22786e17 5470677c e88a73fb 91ff2d93 e273ac02 df8e704c
51e5554d 002e64de fb00b765 713a4881""",
"C server races: state checked, awaited, then written": """
58ad4328 2e60f7ba a6a4e79f 603d3fd1 35642ff1 341678a2 3342118d 2677cc6f afa09416 ddfc0206 e511da53 54143fbd 45ff1cbb
494986a2 57cbb86c 29eb25ab 370c0c9f 008c8bc1 b2c119da 9a32af23 be118e77 0f294c6e 095df042 bc84c3d9 0a1d129d aedd94c1
d8aae923 2ebee104""",
"D client shows stale, half-loaded or lost state": """
89cf168d 280ee0b2 a111ade1 bbf5163d e21c1a22 85e45a96 59c89210 a6b0a281 b0768faf 234af677 fd4958b2 a9cc44df ad9f62c2
f592fc32 348d17fd 162f3a05 6821d9ee 4db460ff ffa76c4e 5a317fb6 7486d414 70ccc1a4 624c0bda 6d3d4d30 532e2d42 206dcbfb
c0aacfb7 9b53aceb e32c501d 9397fd39 f75737a3 c6c94a06""",
"E one of several code paths skips a step (duplicate path or copy drifted)": """
28cc58f7 31d338d3 be57734b 7f496fc2 2870261f a2afd8f0 494986a2 02963ddb aa491b10 6ca8b3d2 e1a86413 a9be79c4 9b53aceb
e32c501d 9397fd39 f75737a3 58abebd7 58859a36 43225b29 6b329054 e017985c 95812499 30667e8d""",
"F Android drifts from the server or web, or does not build": """
6d3d4d30 47c09496 de0b8a6d 14c42648 a6b0a281 c03e3b80 7dd2e34c f8923727 6821d9ee 4f6dceaf 8ab14035 45896b23 89eb8653
57748646 01f1dd9b bbc9a594 f21e32b0 3b2f1e46 021fbf78 0417f52b f16bc5f3 eae5cc59 d7ecc024 b9e552af d64c76d8 b47e3ac7
d66be995 7ef07ae9 bed61e46 09218e22 0bd876dc 27b9f046""",
"G works in dev, fails in the production bundle, image, proxy or cookie policy": """
dcce04e9 2e3c19f1 09f0c1a7 60b62b9c 8ba49881 e5e967aa e55fe6f4 8af6c000 e8b124e1 fc98270f a5e89784 87021e51 b7fec7aa
744f27fe 890d3e5e b4453295 6227667e 9b3ff432 5ffac48c a41a5757 5c8e9b08 4a24afbd 98174d29 d6ce90ad 183b1035""",
"H assumption about an outside model or API that was never checked live": """
2e3c19f1 58bf1ba4 1d6353a8 9a2224ec 62b92593 2cb4ea8e 28c46cd1 56ada985 9f7db2a0 05e0844c 919c89af 8e324738
b7fec7aa cfa13dbe 8ba8f9cc 80c33829 678d66b9 8b66c2d1 d35cd2aa 5ffac48c""",
"I CI, release and runner breakage": """
4b123a30 75f1c832 8210b073 aa0ce2fb 0b64175b 58dc8ace 29e3314a b8b52025 067e9dc5 32e66908 b032cc4c 9d41d294 303184ce
4f6dceaf 46d58a6f 1ddababf a956122c af76c4f0 07e84531 e3e3f845 f697ed85 a6ea29fb 3b2f1e46 91ff2d93 00ac22d2 f2e0ccdb
d7ecc024 6fa1153d 9dfba612 ca64fc0e""",
"J a check that did not run, or could be passed around": """
0b64175b 29e3314a 1844b644 734699d2 667ee823 feab2c21 067e9dc5 fd4958b2 14d480eb 4f7bda04 259a5522 1b40fd8f 55f2c4ad
a6b0a281 4f6dceaf 879de1db 0534477d""",
"K security guard missing, optional or bypassed": """
e017985c a0a82688 59c89210 a6b0a281 5bc76f2e 27d24603 b824aeca 4bd27ac3 09c9d2c2 ddfc0206 2987d1ab f2710a19 af458857 a31a0f8f 2677cc6f feab2c21 c341801d
a868d035 493c8d9e e249c920 a7dcb5e7 9c06dc4e 0bab5c81 e511da53 aa491b10 e88ecdd6 47e38a4f 3dc60ecb 2270c838 dd366ae0
787fb8a4 1dcf0d74 0f0052ff 17a59092 e5397e79 5f7195d2 4e526b18 e40fa9ce 88865ab5 55f2c4ad 0ee72787 2e4fb8a9 a3040671
2cd586b90 e88a73fb""",
"L a parent is deleted and its children live on": """
2ab32b48 2cb97fff 5c79f992 75fbeb5d f2710a19 991ff109 ddfc0206 494986a2 6ad903eb 84ff4e9e c0aacfb7 e22dc9c5""",
"M layout, phone width, focus and accessibility": """
dba673b7 700d33c4 f6c9791d 4f13e1d8 1f042009 c45a691d d0cc17b7 68df8453 bbf5163d 0d5e3cd0 60e2f5f0 40a80920 b65eb7a2
39390c51 e4ad5199 06fdac76 e21c1a22 2efb91b1 95013924 e017985c 4a6e9064 b5decd7f 936b8576 206dcbfb 56994ac6 32130c32
f60de39e a9cc44df 29860137 c30169f4 5a711bfb a8c4ee90 20d03f88 1adf695b 4f858ae8 260bf75b 94ebba10 130b5428 eae5cc59
d7ecc024 0701bc05 c0aacfb7 624c0bda""",
"N docs, skills and agent text went stale": """
12230903 4f4bb354 1bcf2feb 74eddfec f5983403 26cb5c49 011cde4a 259a5522 cd5c9817 5b61d040 a6f5c228 713a4881 a9922f4a
182874cf 4527746b""",
"O performance: work paid for at boot, on every request or per item": """
493336a4 a3c31c79 9b9184ac 10b1d132 4dfafbd8 1ee7dc6c 1356b41e b71a5eac 82e296c3 0d076709 cc8d6e5c 0e531262 aa78145f
cd24d2d0 784173af 66ec4aee cff6720b e06f4570 d53904c9 91a9424d 6821d9ee 804d0707 08a37849 8cd4e996 b3c3a39e 365c20ed
8dd01ad7 4487f4d0 32e66908""",
"P an error is swallowed, mislabelled or reported as success": """
a0cf2d2c 25615bb8 81eeb1b6 e21c1a22 db1c8aa2 7f3acd60 8ba8f9cc 8ff84f9e 3c1db088 b7fec7aa 54143fbd bc84c3d9 5ffac48c
a41a5757 d5248478 4f6dceaf da16c351 30667e8d 53b3abd1 14d480eb 2f74d18f cfa13dbe c0aacfb7 e40fa9ce""",
"Q a merge, sync, revert or redesign silently undid earlier work": """
067e9dc5 ec67cfbb f8923727 5a7bb029 67abad90 170b0d09 9d9989a3 4f858ae8 4a6e9064 57748646 89eb8653 c3f14635 57369310
14c42648 ad9f62c2""",
"R React Doctor findings cleaned up in a commit after the feature": """
a2fa0256 46e19890 122fa1ce 6a099c21 d1797c0a 5755f4b5 11cde535 c84f9cab e0319f6c bc235d81 f54218c9 d0790723 202d0101
67d1f797 82b73d90 89da62cf a1bb5282 348d17fd 59d08563 bc1ea4e4 5072a2a1""",
"S dates: wall clock, time zone or fixed-date fixtures": """
dbf80b01 21b45096 5834ce62 eafaa330 ba068e89 2efb91b1 bbf5163d 5dba7270 58c61a4c 5f4532bf 91ff2d93 624c0bda 4a24afbd ca13a113""",
}
# Sub-groups with their own enforcer
SUB = {
"K1 SSRF / outbound request not guarded": "5bc76f2e 2677cc6f feab2c21 c341801d e88ecdd6 47e38a4f 787fb8a4 e5397e79 4e526b18 55f2c4ad e88a73fb",
"K2 guest reaches owner data or control": "4bd27ac3 09c9d2c2 ddfc0206 a31a0f8f 2677cc6f 59c89210 a6b0a281 493c8d9e e249c920 e511da53 a7dcb5e7 1dcf0d74 88865ab5 e40fa9ce",
"K3 step-up missing or misreported": "e017985c a0a82688 b824aeca a31a0f8f a868d035 aa491b10 e88ecdd6 3dc60ecb",
"B1 fixed dates": "dbf80b01 21b45096 5834ce62 eafaa330 5f4532bf ca13a113 624c0bda",
"B2 timeouts under load, raised or cut": "8280e292 22e37cdb 4ec45946 dbe637ca 0d076709 66ec4aee d53904c9 46d58a6f a6804775 a58f6bd5 cdc74ab7 63c72406 624c0bda",
"B3 state leaking between test files": "dbf80b01 836915a0 71973eef 1d8b5e3c cc8d6e5c 5a711bfb 8ade16fa 0534477d 22786e17 5470677c e88a73fb 91ff2d93 2a518fef",
"B4 popup, animation or async UI read too early": "c69d75a6 067e9dc5 68b39cf9 fbd8ec06 efb249ff 7462e5b1 b3b9790f 8ade16fa 70ccc1a4 a58f6bd5",
"A1 Android wire fixtures or endpoints": "e6637d3f 01f1dd9b 57748646 bbc9a594 f21e32b0 021fbf78 f16bc5f3 6821d9ee",
"A2 golden traces re-recorded late": "41a25746 33bd40c0 ccfb81cc e709db69 4d950caa 3b2f1e46 f21e32b0",
"A3 e2e specs and verify journeys": "6e9cec41 81eeb1b6 1bc7e458 879de1db 3f8ffc2d d63d71b4 531a821d 5a711bfb 48b4bf3c b9e0ad8c 4ed08e43 37615ead 9cce6a70 98262274 fb18b2f6 916e64e4 b2175fa5 f1da21a6 cdc74ab7 4a08ef17 81a56ff5 021fbf78 5a317fb6",
"O1 heavy library or page loaded up front": "0e531262 aa78145f cd24d2d0 784173af 66ec4aee cff6720b e06f4570 d53904c9",
"O2 tokens sent to the model on every request": "1ee7dc6c 1356b41e b71a5eac 82e296c3 08a37849 8cd4e996",
"O3 live streams: connections, buffers, repaint": "9b9184ac 10b1d132 4dfafbd8 6821d9ee",
"I1 CI time budget raised or refitted": "32e66908 b032cc4c 4f6dceaf af76c4f0 07e84531 e3e3f845 f697ed85 a6ea29fb 91ff2d93",
}
# class -> [(enforcer, sha that added it)]
ENFORCERS = {
"A": [("verify-journey-routes test","879de1db"),("e2e runs in CI","4d7e283a"),("wire-fixtures.test.ts","7dd2e34c")],
"A1": [("wire-fixtures.test.ts","7dd2e34c")],
"A3": [("verify-journey-routes test","879de1db"),("e2e runs in CI","4d7e283a")],
"A2": [("golden traces","a31a0f8f")],
"B": [("file-isolation guard","71973eef"),("check:test-slack","0d076709")],
"B1": [("FIXED_NOW freeze","eafaa330"),("R30","5f4532bf")],
"B2": [("check:test-slack","0d076709")],
"B3": [("file-isolation guard","71973eef")],
"B4": [("R29","7462e5b1")],
"C": [("state-machine guards","341678a2"),("R19","45ff1cbb")],
"D": [("R15","b0768faf"),("Resource states, R23","3d5b0444")],
"E": [("check:duplicates","3d5b0444")],
"F": [("check:merge-main VERSION_CODE","14c42648"),("wire-fixtures.test.ts","7dd2e34c")],
"G": [("prod-smoke","b4453295")],
"H": [],
"I": [("one gate list","b1fb145f")],
"J": [("check:coverage / rule table","734699d2")],
"K": [("R20 access tier","3d5b0444"),("R28 outbound","55f2c4ad")],
"K1": [("R28","55f2c4ad")],
"K2": [("GUEST_ACCESS table","0c1f5c59"),("viewer required","2270c838")],
"K3": [("SESSION_INVALID / R9","04ab3cbe"),("R20 access tier","3dc60ecb")],
"L": [("BOT_RESOURCES","75fbeb5d"),("thread rows test","6ad903eb")],
"M": [("check:layout","c30169f4"),("Outtrue lint","af7f66c6")],
"N": [("check:doc-refs","74eddfec"),("wider doc-refs scan","259a5522")],
"O": [], "O1": [], "O2": [],"O3": [],
"I1": [("budget is a warning","91ff2d93")],
"P": [("R17","8ff84f9e")],
"Q": [("check:merge-main","14c42648")],
"R": [("five rules off","88e7c6c1")],
"S": [("FIXED_NOW freeze","eafaa330"),("R32","58c61a4c")],
}

# Commits that added or widened a check rather than repairing one more instance. Counted in n, excluded from "after enforcer".
PREVENTION = """b0768faf 234af677 3dc60ecb 2270c838 45ff1cbb fd4958b2 14d480eb 7462e5b1 5f4532bf 55f2c4ad c30169f4 0d076709 14c42648
7dd2e34c 74eddfec 88e7c6c1 c03e3b80 58c61a4c 75fbeb5d 890d3e5e b4453295 8ff84f9e 4f7bda04 eafaa330 71973eef 2a518fef 1844b644
734699d2 667ee823 879de1db 259a5522 cc8d6e5c 9a32af23 27b9f046 011cde4a""".split()
# Bodies read by hand: the commit says main (or every PR/CI job) was red or did not build
MAIN_RED = """81eeb1b6 21b45096 c69d75a6 8ff84f9e 067e9dc5 2270c838 ec67cfbb 5a711bfb 6fa1153d d53904c9 66ec4aee 9dfba612 4f6dceaf 1ddababf
57748646 57369310 3b2f1e46 021fbf78 8ade16fa f16bc5f3 d7ecc024""".split()
