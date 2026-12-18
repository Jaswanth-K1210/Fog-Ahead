"""Puts the facts of a check (from requests.explain) into at most two sentences. It decides nothing."""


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
