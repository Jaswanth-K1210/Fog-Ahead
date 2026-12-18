from ahead import *
def test_bands():
    assert band(40)=="very dense fog" and band(80)=="dense fog" and band(300)=="moderate fog" and band(9000)=="clear"
def test_leaving_later_clears_this_morning():
    f = dict((m, k) for k, m in best_leave(360, 660))
    assert f[360] > 150 and f[600] == 0
def test_wind_chill_only_applies_in_cold_and_wind():
    assert wind_chill(15, 0, 40) == 15 and wind_chill(8, 0, 0) == 8 and wind_chill(7.6, 4.6, 40) < 4
