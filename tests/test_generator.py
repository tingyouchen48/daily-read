from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch, MagicMock
from generator import generate_daily as job
from generator.vocab_checker import BASE, analyze_article, is_tech, lemmatize, resolve, words

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = ROOT / "www" / "articles"
SEEDS = [f"2026-12-{i:02d}" for i in range(5, 21)]


def first():
    return job.read(LIBRARY / "2026-12-07.json")


class Vocabulary(unittest.TestCase):
    def test_lemma(self):
        for text, lemma in dict(went="go", made="make", thought="think", feet="foot",
                                studies="study", running="run", boxes="box", walked="walk",
                                played="play", goes="go", drives="drive", stopped="stop",
                                faster="fast", fastest="fast", quickly="quick", happily="happy",
                                using="use", bigger="big", trying="try", making="make").items():
            with self.subTest(text=text):
                self.assertEqual(lemmatize(text), lemma)
        self.assertEqual(resolve("saw", {"see": 1, "saw": 2}), 2)
        self.assertEqual(resolve("saw", {"see": 1}), 1)

    def test_whitelist(self):
        self.assertTrue(is_tech("GPUs"))
        self.assertFalse(is_tech("GPUss"))
        for w in "GPU GPUs CPU VRAM SSD OLED FPS AI LLM LoRA API RAM Unity Steam PS1 RGB NVIDIA AMD HTML JSON 8GB 4-bit".split():
            self.assertTrue(is_tech(w), w)
        self.assertFalse(is_tech("unfamiliar"))
        self.assertGreaterEqual(len(BASE), 1500)
        self.assertTrue(all(s.isascii() and s.islower() and s.isalpha() for s in BASE))

    def test_ratio_and_limits(self):
        for unknown, count, ok in [(15, 100, True), (16, 100, False), (0, 74, False),
                                   (0, 75, True), (0, 145, True), (0, 146, False)]:
            a = first()
            a["glossary"]["xylor"] = {"lemma":"xylor","zh":"測試字","pos":"n."}
            a["sentences"] = [dict(a["sentences"][0], en="xylor "*unknown+"sky "*(count-unknown))]
            a["word_count"] = count
            result = analyze_article(a)
            self.assertEqual(result["oov_ratio"], unknown/count)
            self.assertEqual(result["ok"], ok, result)

    def test_challenge_limits_and_stopwords(self):
        a = first()
        a["glossary"]["xylor"] = {"lemma":"xylor","zh":"測試字","pos":"n."}
        for unknown, count, ok in [(22,100,True), (23,100,False), (0,165,True), (0,166,False)]:
            a["sentences"] = [dict(a["sentences"][0], en="xylor "*unknown+"sky "*(count-unknown))]
            a["word_count"] = count
            self.assertEqual(analyze_article(a, mode="challenge")["ok"], ok)
        a = job.read(LIBRARY/"2026-12-06.json")
        del a["glossary"]["an"]
        self.assertIn("an", analyze_article(a)["missing_glossary"])

    def test_title_coverage(self):
        a = first()
        a["title"] = "Zorple"
        result = analyze_article(a)
        self.assertEqual(result["missing_glossary"], ["zorple"])
        self.assertEqual(result["word_count"], a["word_count"])

    def test_missing_gloss(self):
        a = first()
        del a["glossary"]["mountain"]
        report = analyze_article(a)
        self.assertFalse(report["ok"])
        self.assertIn("mountain", report["missing_glossary"])
        self.assertLess(report["coverage"], 1)

    def test_schema(self):
        source = first()
        for field in source:
            a = deepcopy(source)
            del a[field]
            self.assertFalse(analyze_article(a)["ok"], field)
        for field in ("zh", "simple_en", "en"):
            a = first()
            a["sentences"][0][field] = ""
            self.assertFalse(analyze_article(a)["ok"])
        for invalid in [None, [], {}, {"glossary": 1}, {"date": None}, {"source_url": 0}]:
            self.assertFalse(analyze_article(invalid)["ok"])

    def test_all_articles(self):
        rows = job.read(LIBRARY/"index.json")
        self.assertCountEqual([a["id"] for a in rows],
                              [p.stem for p in LIBRARY.glob("*.json") if p.stem != "index"])
        for row in rows:
            a = job.read(LIBRARY / (row["id"] + ".json"))
            result = analyze_article(a)
            self.assertTrue(result["ok"], (row["id"], result["errors"]))
            self.assertEqual(result["coverage"], 1)
            for token in words(a["title"] + " " + " ".join(s["en"] for s in a["sentences"])):
                self.assertTrue(resolve(token, a["glossary"]), (a["id"], token))
            for phrase in a["phrases"]:
                self.assertTrue(any(phrase in s["en"].lower() for s in a["sentences"]), phrase)

    def test_seed_metadata(self):
        index = job.read(LIBRARY/"index.json")
        self.assertEqual([a["id"] for a in index if a["id"] in SEEDS], SEEDS[::-1])
        for day in SEEDS:
            with self.subTest(day=day):
                a = job.read(LIBRARY / (day+".json"))
                self.assertEqual(a, job.read(ROOT / "fallback_articles" / (day+".json")))
                result = analyze_article(a)
                self.assertTrue(result["ok"], result["errors"])
                self.assertEqual(result["coverage"], 1)
                if day < "2026-12-07":
                    self.assertEqual((a["category"], a["difficulty"], a["original_ratio"]),
                                     ("Challenge", "real", 100))
                    self.assertTrue(120 <= a["word_count"] <= 145)
                    self.assertEqual(a["reading_seconds"], (a["word_count"] + 1)//2)
                else:
                    self.assertTrue(85 <= a["word_count"] <= 130)
                    self.assertTrue(40 <= a["reading_seconds"] <= 60)
                for sentence in a["sentences"]:
                    for token in words(sentence["en"]):
                        self.assertIn(token, a["glossary"])
                self.assertEqual(next(r for r in index if r["id"] == day),
                                 {k:a[k] for k in job.INDEX_KEYS if k in a})

    def test_fallback_pool(self):
        pool = list((ROOT/"fallback_articles").glob("*.json"))
        self.assertGreater(len(pool),14)
        for path in pool:
            report = analyze_article(job.read(path))
            self.assertTrue(report["ok"], (path,report))


class Publishing(unittest.TestCase):
    def setUp(self):
        mock_log = patch.object(job, "print", create=True)
        mock_log.start()
        self.addCleanup(mock_log.stop)
        env = patch.dict(os.environ, {}, clear=True)
        env.start()
        self.addCleanup(env.stop)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.pool = self.root / "fallback_articles"
        shutil.copytree(ROOT / "fallback_articles",self.pool)
        self.folder = self.root/"www"/"articles"
        self.index = self.folder/"index.json"
        self.initial = [r for r in job.read(LIBRARY/"index.json") if r["id"] in SEEDS]
        job.atomic_json(self.index,self.initial)

    @patch.object(job, "urlopen", side_effect=AssertionError("Unexpected network request"))
    def test_promote_index_and_idempotence(self, _):
        for i in range(2):
            stamp = "2027-01-0"+str(i+1)
            result = job.publish(stamp,self.root)
            self.assertEqual(result["date"], stamp)
            self.assertEqual(result, job.read(self.folder/(stamp+".json")))
            self.assertEqual(result["title"],job.read(self.pool/f"2026-12-{21+i}.json")["title"])
            self.assertIsNone(job.publish(stamp,self.root))
        rows = job.read(self.index)
        self.assertEqual([a["id"] for a in rows[:2]], ["2027-01-02","2027-01-01"])
        self.assertEqual(len(rows),len(SEEDS)+2)
        self.assertFalse(list(self.folder.glob("*.tmp")))
        self.assertEqual(job.publish("2027-01-03",self.root)["category"], "Challenge")
        self.assertEqual(job.publish("2027-01-04",self.root)["title"], first()["title"])
        manual = job.publish("2027-01-05", self.root, mode="challenge")
        self.assertEqual(manual["category"], "Challenge")

    @patch.object(job, "fetch_items", return_value=[{"title":"Guide","url":"https://example.org/"}])
    @patch.object(job, "gemini")
    def test_sunday_challenge_generation(self, call, _):
        os.environ["GEMINI_API_KEY"] = "mock-key"
        article = job.read(self.pool / "2026-12-05.json")
        incomplete = deepcopy(article)
        del incomplete["glossary"]["computer"]
        call.side_effect = [incomplete, article]
        result = job.generate("2027-01-03", [])
        self.assertEqual(call.call_count, 2)
        self.assertEqual(call.call_args.args[-1], "challenge")
        self.assertIn("computer", str(call.call_args.args[2]))
        self.assertEqual((result["category"], result["difficulty"], result["original_ratio"]),
                         ("Challenge", "real", 100))

    def test_atomic_failure_cleanup(self):
        with self.assertRaises(TypeError):
            job.atomic_json(self.index, object())
        with patch.object(job.os, "fsync", side_effect=OSError), self.assertRaises(OSError):
            job.atomic_json(self.index, [])
        self.assertFalse(list(self.folder.glob("*.tmp")))
        self.assertEqual(job.read(self.index), self.initial)

    @patch.object(job, "notify")
    def test_index_recovery(self, notify):
        a = job.publish("2027-01-01",self.root)
        job.atomic_json(self.index,self.initial)
        self.assertEqual(job.publish("2027-01-01",self.root),a)
        self.assertEqual(job.read(self.index)[0]["title"], a["title"])
        notify.assert_called_once_with(a)

    @patch.object(job, "fetch_items", return_value=[{"title":"A","url":"https://example.org/"}])
    @patch.object(job, "gemini")
    @patch.object(job.time, "sleep")
    def test_backoff_and_duplicate_title(self, sleep, gemini, _):
        os.environ["GEMINI_API_KEY"] = "mock-key"
        story = first()
        story["title"] = "The Sky"
        gemini.side_effect = [job.HTTPError("url", code, "retry", {}, None)
                              for code in (429, 503)] + [story]
        self.assertIsNone(job.generate("2027-01-01", [{"title":"THE SKY"}]))
        self.assertEqual([c.args for c in sleep.call_args_list], [(2,), (4,)])

    @patch.object(job, "FEEDS", ["https://example.org/feed"])
    @patch.object(job, "urlopen")
    def test_atom_links(self, urlopen):
        for rel in ('rel="alternate"', '', 'rel="related"'):
            xml = f"""<feed xmlns="http://www.w3.org/2005/Atom"><entry>
                <title>A</title><summary>Story</summary>
                <link rel="self" href="https://example.org/feed"/>
                <link {rel} href="https://example.org/story"/>
                </entry></feed>"""
            urlopen.return_value.__enter__.return_value.read.return_value = xml.encode()
            expected = "feed" if "related" in rel else "story"
            self.assertEqual(job.fetch_items()[0]["url"], "https://example.org/" + expected)

    @patch.object(job,"fetch_items",return_value=[{"title":"Original","url":"https://example.org/"}])
    @patch.object(job,"gemini")
    def test_retry_and_recover(self, call, _):
        os.environ["GEMINI_API_KEY"] = "mock-key"
        missing = first()
        del missing["glossary"]["mountain"]
        hard = first()
        hard["sentences"][0]["en"] = "xylor "*24
        final = first()
        final["title"] = "The Sky"
        call.side_effect = [missing, hard, final]
        a = job.publish("2027-01-01",self.root)
        self.assertEqual(call.call_count,3)
        self.assertIn("Missing glosses",str(call.call_args_list[1]))
        self.assertIn("OOV",str(call.call_args_list[2]))
        self.assertEqual(a["source_title"], "Original")

    @patch.object(job,"fetch_items",return_value=[{"title":"test"}])
    @patch.object(job,"gemini",side_effect=TimeoutError())
    def test_fallback_after_three_failures(self, call, _):
        os.environ["GEMINI_API_KEY"]="fake"
        a = job.publish("2027-01-01",self.root)
        self.assertEqual(call.call_count,3)
        self.assertTrue(analyze_article(a)["ok"])

    @patch.object(job, "urlopen")
    def test_feed_timeout_and_real_shape(self, urlopen):
        xml = b"<rss><channel><item><title>A</title><link>https://example.org/a</link><description>Test</description></item></channel></rss>"
        res = MagicMock()
        res.__enter__.return_value.read.return_value = xml
        urlopen.side_effect = [TimeoutError(),res,TimeoutError(),TimeoutError()]
        self.assertEqual(job.fetch_items(),[{"title":"A","url":"https://example.org/a","summary":"Test"}])

    @patch.object(job,"post")
    def test_gemini_contract(self, post):
        post.return_value = json.dumps({"candidates":[{"content":{"parts":[{"text":"{}"}]}}]})
        self.assertEqual(job.gemini({}, "test-key", []),{})
        url, data, headers = post.call_args.args
        self.assertIn("gemini-2.5-flash:generateContent",url)
        self.assertEqual(data["generationConfig"]["responseMimeType"],"application/json")
        self.assertEqual(headers["x-goog-api-key"],"test-key")

    @patch.object(job,"post")
    def test_opt_in_notifications(self, post):
        a = first()
        os.environ["SITE_URL"] = "https://example.org/read/"
        job.notify(a)
        post.assert_not_called()
        os.environ.update(DISCORD_WEBHOOK_URL="https://example.org/mock",
                          TELEGRAM_BOT_TOKEN="fake", TELEGRAM_CHAT_ID="123")
        job.notify(a)
        message = a["hook_zh"] + "\nhttps://example.org/read/?article=" + a["date"]
        self.assertEqual(post.call_args_list[0].args[1]["content"],message)
        self.assertEqual(post.call_args_list[1].args[1],{"chat_id":"123","text":message})
