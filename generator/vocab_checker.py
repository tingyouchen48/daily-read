"""Validation shared by the daily job and the offline seed library."""
from datetime import date
import re
from pathlib import Path
from urllib.parse import urlsplit

BASE = set(Path(__file__).with_name("base_vocab.txt").read_text(encoding="utf-8").split())
TECH = set("""gpu vram cpu ssd oled fps ai llm lora qlora api ram unity steam ps1 rgb
nvidia amd html json doom minecraft creeper notch pac-man blinky pinky clyde inky
crash bandicoot playstation portal anc cd pc usb led lcd kv gb mb kb tb mib ios
android windows linux python javascript wifi wi-fi bluetooth gemini gpt rtx chatgpt
intel valve sony apple google microsoft switch minecraft tts hz mhz ghz fps hdr""".split())
STOP = set("""a an the it its he she him her his they them we us our i my your you their this
that these those is am are was were be been being have has had do does did not and
or but if as than for by in on of at to from with so can could will would may might
must should there who which what when where how why while""".split())
IRREGULAR = dict(pair.split(":") for pair in """
am:be are:be is:be was:be were:be been:be being:be went:go gone:go did:do done:do
does:do has:have had:have made:make took:take taken:take came:come became:become
got:get gotten:get ran:run wrote:write written:write read:read drove:drive driven:drive
saw:see seen:see knew:know known:know found:find thought:think told:tell gave:give
given:give felt:feel left:leave kept:keep grew:grow grown:grow built:build bought:buy
brought:bring caught:catch chose:choose chosen:choose broke:break broken:break
fell:fall fallen:fall drew:draw drawn:draw stood:stand lost:lose sent:send said:say
heard:hear meant:mean set:set hit:hit cut:cut put:put held:hold paid:pay sat:sit
spoke:speak spoken:speak ate:eat eaten:eat began:begin begun:begin taught:teach
slept:sleep spent:spend won:win wore:wear worn:wear better:good best:good worse:bad
worst:bad children:child men:man women:woman people:person mice:mouse feet:foot
teeth:tooth leaves:leave lying:lie dying:die uses:use using:use used:use hidden:hide
""".split())
TOKEN = re.compile(r"[a-zA-Z0-9]+(?:['’-][a-zA-Z0-9]+)*")
CATEGORIES = ("Gaming", "Hardware", "AI", "Tech", "Challenge")


def words(text):
    return TOKEN.findall(text.lower().replace("’", "'"))


def candidates(word):
    w = word.lower().replace("’", "'")
    if w in IRREGULAR:
        yield IRREGULAR[w]
    if w.endswith("'s"):
        yield w[:-2]
    for suffix in ("ies", "ied", "iest", "ier", "ily"):
        if w.endswith(suffix) and len(w) > len(suffix) + 1:
            yield w[:-len(suffix)] + "y"
    for suffix in ("ing", "ed", "er", "est", "ly"):
        if w.endswith(suffix) and len(w) >= len(suffix) + 2:
            stem = w[:-len(suffix)]
            if stem[-1] == stem[-2] and stem[-1] in "bdgmnprt":
                yield stem[:-1]
            yield stem
            yield stem + "e"
    if w.endswith(("ses", "xes", "zes", "ches", "shes", "oes")):
        yield w[:-2]
    if w.endswith("s") and not w.endswith(("ss", "us", "is")):
        yield w[:-1]


def lemmatize(word):
    w = word.lower().replace("’", "'")
    if w in IRREGULAR:
        return IRREGULAR[w]
    if w.endswith("ly") and w[:-2] in BASE:
        return w[:-2]
    if w in BASE or w in TECH:
        return w
    options = list(candidates(w))
    return next((s for s in options if s in BASE or s in TECH), options[0] if options else w)


def is_tech(word):
    w = word.lower()
    return w in TECH or (w.endswith("s") and w[:-1] in TECH) or bool(re.fullmatch(
        r"\d+(?:gb|mb|tb|hz|fps|d|k|-bit)?", w))


def is_familiar(word):
    return any(form in BASE or form in STOP or is_tech(form)
               for form in [word, *candidates(word)])


def resolve(word, glossary):
    return next((glossary[k] for k in [word, *candidates(word)] if k in glossary), None)


def analyze_article(article_dict, mode=None):
    a = article_dict if isinstance(article_dict, dict) else {}
    challenge = mode == "challenge" or (mode is None and a.get("category") == "Challenge")
    max_words, max_oov = (165, 0.22) if challenge else (145, 0.15)
    errors = []
    if mode == "standard" and a.get("category") == "Challenge":
        errors.append("Challenge requires challenge mode")
    def filled(obj, fields):
        return isinstance(obj, dict) and all(isinstance(obj.get(k), str) and
                                             obj[k].strip() for k in fields.split())

    if not filled(a, "id date title hook_zh category source_title source_url"):
        errors.append("Missing article metadata")
    try:
        if date.fromisoformat(a["date"]).isoformat() != a["date"] or a["id"] != a["date"]:
            errors.append("Expected ISO date and matching id")
        url = urlsplit(a["source_url"])
        if url.scheme != "https" or not url.hostname:
            errors.append("Expected HTTPS source")
    except (KeyError, TypeError, ValueError, AttributeError):
        errors.append("Invalid date or source")
    if a.get("category") not in CATEGORIES:
        errors.append("Invalid category")
    sentences = a.get("sentences")
    if not isinstance(sentences, list) or not sentences or not all(
            filled(s, "en zh simple_en") for s in sentences):
        errors.append("Incomplete sentences")
        sentences = []
    for s in sentences:
        if not words(s["en"]) or not words(s["simple_en"]) or not re.search(
                r"[\u3400-\u9fff]", s["zh"]) or re.search(r"[\u3400-\u9fff]", s["en"] + s["simple_en"]):
            errors.append("Expected English sentence, Chinese translation and English paraphrase")
            break

    tokens = words(" ".join(s["en"] for s in sentences))
    count = len(tokens)
    if not 75 <= count <= max_words or a.get("word_count") != count:
        errors.append(f"Actual word count {count} must match metadata and be 75..{max_words}")
    if type(a.get("reading_seconds")) is not int or a["reading_seconds"] < 1:
        errors.append("Invalid reading_seconds")

    for key, fields in (("glossary", "lemma zh pos"), ("phrases", "zh note")):
        mapping = a.get(key)
        if not isinstance(mapping, dict) or not mapping or not all(
                isinstance(k, str) and k.strip() and k == k.strip().lower()
                and filled(v, fields) and re.search(r"[\u3400-\u9fff]", v["zh"])
                for k, v in mapping.items()):
            errors.append("Invalid " + key)
    glossary = a.get("glossary") if isinstance(a.get("glossary"), dict) else {}
    required = set(tokens) if challenge else set(tokens) - STOP
    if isinstance(a.get("title"), str):
        required.update(words(a["title"]))
    missing = sorted(w for w in required if not filled(resolve(w, glossary), "lemma zh pos"))
    if missing:
        errors.append("Missing glosses: " + ", ".join(missing))
    unknown = [w for w in tokens if not is_familiar(w)]
    ratio = len(unknown) / max(1, count)
    if ratio > max_oov:
        errors.append(f"OOV {ratio:.1%} exceeds {max_oov:.0%}: " + ", ".join(sorted(set(unknown))))
    return dict(ok=not errors, errors=errors, word_count=count, oov_ratio=ratio,
                oov_words=sorted(set(unknown)), missing_glossary=missing,
                coverage=1 - len(missing) / max(1, len(required)))
