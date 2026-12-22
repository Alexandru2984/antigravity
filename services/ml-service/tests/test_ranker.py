from ml_service.main import ListingSignal, recommendations_for


def test_the_ranker_is_deterministic() -> None:
    signal = ListingSignal(category="electronice", price=1200)
    first = recommendations_for(signal)
    assert first == recommendations_for(signal)
    assert first["price_band"] == "mid_market"
    assert first["recommendations"][0]["item"] == "USB-C docking station"


def test_unknown_categories_are_general() -> None:
    result = recommendations_for(ListingSignal(category="unknown", price=100))
    assert (result["category"], result["price_band"]) == ("general", "entry")
