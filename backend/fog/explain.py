"""Puts the facts of a check (from requests.explain) into at most two sentences. It decides nothing.

Bedrock words them when it can. Its text is used only if `problem` finds nothing wrong with it; otherwise the
template speaks."""
import json
import re
import unicodedata

MODEL = "us.amazon.nova-2-lite-v1:0"
SYSTEM = """You tell a commuter in North India what a fog forecast says about one trip. You get the facts as JSON.
Write one or two short sentences of plain {language}, and nothing else.
- Use only the facts. Copy numbers and 24-hour times exactly, in digits. Never calculate, round or add a number.
- fog_km is the distance on which dense fog is expected. If it is above 0, state it.
- unknown_km is the distance without a forecast. If it is above 0, state it, and never describe that part as clear.
- If best_leave is there and its depart differs from depart, say that the least dense fog is expected when leaving then.
- Say where fog is expected. Never call a trip or a time safe, and give no other advice."""
WORDS = re.compile(
    r"\b(zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy"
    r"|eighty|ninety|hundred|thousand|half|quarter|double|twice|[ap]\.?m)\b"
    r"|(?<!\S)(शून्य|दो|तीन|चार|पाँच|पांच|छह|सात|आठ|नौ|दस|बीस|तीस|चालीस|पचास|सौ|हज़ार|हजार|आधा|आधे|आधी|डेढ़|ढाई)(?!\S)", re.I)


class Refused(Exception):
    """The model answered, but its text may not be shown. The message names the rule and never quotes the text."""


def problem(text: str, stop: str, facts: dict) -> str | None:
    """Why this text may not be shown, or None. A text that drops or adds a number would change the answer."""
    if stop != "end_turn" or not 0 < len(text) <= 500:
        return "length"
    if len(re.findall(r"[.!?।]+(?=\s|$)", text)) > 2:
        return "sentences"
    if re.search(r"\b(un)?safe|सुरक्षित", text, re.I):
        return "safe"
    if facts["unknown_km"] and re.search(r"\bclear|साफ", text, re.I):
        return "missing data called clear"
    plain = "".join(str(unicodedata.digit(c)) if c.isdigit() else c for c in unicodedata.normalize("NFKC", text))
    if WORDS.search(plain) or any(c.isnumeric() and not c.isdigit() for c in plain):
        return "number in words"
    best = facts["best_leave"]
    times = {f"{t:%H:%M}" for part in (facts, best or {}) for t in (part.get("depart"), part.get("arrive")) if t}
    kms = {float(v) for v in (facts["km"], facts["fog_km"], facts["unknown_km"], *([best["fog_km"]] if best else []))}
    said_times, said_kms = set(), set()
    for token in re.findall(r"-?\d+(?:[:.,]\d+)*", plain):
        if re.fullmatch(r"\d{1,2}:\d\d", token):
            said_times.add(token.zfill(5))
        elif re.fullmatch(r"\d+(\.\d+)?", token):
            said_kms.add(float(token))
        else:
            return "number not in the result"
    if not said_times <= times or not said_kms <= kms:
        return "number not in the result"
    if any(facts[f] and facts[f] not in said_kms for f in ("fog_km", "unknown_km")):
        return "distance left out"
    if best and best["depart"] != facts["depart"] and f"{best['depart']:%H:%M}" not in said_times:
        return "best time left out"
    return None


def bedrock(client, facts: dict, language: str) -> str:
    """The model's wording. Raises Refused, or whatever the call raised."""
    trip = lambda f: {k: f"{v:%H:%M}" if k in ("depart", "arrive") else v for k, v in f.items()}
    shown = {**trip(facts), "best_leave": facts["best_leave"] and trip(facts["best_leave"])}
    answer = client.converse(
        modelId=MODEL,
        system=[{"text": SYSTEM.format(language="Hindi, in Devanagari script" if language == "hi" else "English")}],
        messages=[{"role": "user", "content": [{"text": json.dumps(shown)}]}],
        inferenceConfig={"maxTokens": 300, "temperature": 0},
    )
    text = " ".join(" ".join(c["text"] for c in answer["output"]["message"]["content"] if "text" in c).split())
    if why := problem(text, answer["stopReason"], facts):
        raise Refused(why)
    return text


def template(facts: dict, language: str) -> str:
    """Only numbers that are in the result. A trip without a forecast is never described as clear."""
    hindi = language == "hi"
    leave, fog, unknown = f"{facts['depart']:%H:%M}", facts["fog_km"], facts["unknown_km"]
    f, u = f"{fog:g}", f"{unknown:g}"
    if unknown and unknown >= facts["km"] and not fog:
        first = (f"{leave} बजे निकलने पर इस रास्ते का पूर्वानुमान उपलब्ध नहीं है।" if hindi
                 else f"There is no forecast for this route if you leave at {leave}.")
    elif unknown and fog:
        first = (f"{leave} बजे निकलने पर {f} किमी पर घना कोहरा मिलने का अनुमान है, और {u} किमी का पूर्वानुमान उपलब्ध नहीं है।" if hindi
                 else f"If you leave at {leave}, dense fog is expected on {f} km, and there is no forecast for {u} km.")
    elif unknown:
        first = (f"{leave} बजे निकलने पर {u} किमी का पूर्वानुमान उपलब्ध नहीं है, और बाकी रास्ते पर घने कोहरे का अनुमान नहीं है।" if hindi
                 else f"If you leave at {leave}, there is no forecast for {u} km, and no dense fog is expected on the rest.")
    elif fog:
        first = (f"{leave} बजे निकलने पर {f} किमी पर घना कोहरा मिलने का अनुमान है।" if hindi
                 else f"If you leave at {leave}, dense fog is expected on {f} km of the route.")
    else:
        first = (f"{leave} बजे निकलने पर इस रास्ते पर घने कोहरे का अनुमान नहीं है।" if hindi
                 else f"If you leave at {leave}, no dense fog is expected on this route.")

    best = facts["best_leave"]
    if not best or best["depart"] == facts["depart"]:
        return first
    go, there, b = f"{best['depart']:%H:%M}", f"{best['arrive']:%H:%M}", f"{best['fog_km']:g}"
    second = (f"घना कोहरा सबसे कम, {b} किमी, {go} बजे निकलने पर मिलने का अनुमान है, और आप {there} बजे पहुँचेंगे।" if hindi
              else f"The least dense fog, {b} km, is expected if you leave at {go} and arrive at {there}.")
    return f"{first} {second}"
