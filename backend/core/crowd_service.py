from typing import List, Optional, Tuple, Dict

from backend.core import zones


def _is_safe_candidate(zone: zones.Zone) -> bool:
    """Return True if the zone exists and is not red.

    This helper only verifies existence and that the zone's status is not 'red'.
    Caller is responsible for excluding the origin zone itself.
    """
    if zone is None:
        return False
    return zone.status != "red"


def _rank_key(zone: zones.Zone) -> Tuple[int, int, str]:
    """Return a sort key for candidate zones.

    Lower keys are better. Key tuple order:
    1. status_rank (green=0, yellow=1)
    2. density (lower is better)
    3. zone id (string) as deterministic tie-breaker
    """
    status_rank = 0 if zone.status == "green" else 1
    return (status_rank, zone.density, zone.id)


def _choose_best(candidates: List[zones.Zone]) -> Optional[zones.Zone]:
    """Choose the best zone from candidates using `_rank_key`.

    Returns None when candidates is empty.
    """
    if not candidates:
        return None
    return sorted(candidates, key=_rank_key)[0]


def get_recommendation(from_zone_id: str) -> Dict:
    """Return a recommendation dict for `from_zone_id`.

    Behavior:
    - If `from_zone_id` is invalid, return {"from_zone": id, "error": "zone_not_found"}
    - If the zone is not red, return recommendation=None with reason "not_red".
    - Consider only directly connected zones. Exclude the original zone and any red neighbors.
    - Prefer green over yellow; within same status pick lowest density; tie-break by id.
    - If a candidate is found, return the recommendation block; otherwise return reason "no_safe_neighbor".
    """
    origin = zones.get_zone(from_zone_id)
    if origin is None:
        return {"from_zone": from_zone_id, "error": "zone_not_found"}

    result = {
        "from_zone": origin.id,
        "from_density": origin.density,
        "from_status": origin.status,
        "recommendation": None,
        "reason": None,
    }

    # No redirect needed for non-red zones
    if origin.status != "red":
        result["reason"] = "not_red"
        return result

    # Get directly connected zones
    neighbors = zones.get_direct_connected_zones(origin.id)
    if not neighbors:
        result["reason"] = "no_safe_neighbor"
        return result

    # Filter safe candidates (not same zone, not red)
    candidates = [z for z in neighbors if z.id != origin.id and _is_safe_candidate(z)]

    if not candidates:
        result["reason"] = "no_safe_neighbor"
        return result

    best = _choose_best(candidates)
    if best is None:
        result["reason"] = "no_safe_neighbor"
        return result

    result["recommendation"] = {
        "to_zone": best.id,
        "to_density": best.density,
        "to_status": best.status,
    }
    return result
