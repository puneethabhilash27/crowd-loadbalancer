from dataclasses import dataclass
import threading
from typing import Dict, List, Optional


@dataclass
class Zone:
    id: str
    name: str
    density: int = 0
    status: str = "green"
    capacity: int = 100
    yellow_threshold: int = 50
    red_threshold: int = 80
    transition_number: int = 0

    def classify(self) -> str:
        """Classify using this zone's configured density thresholds."""
        if self.density < self.yellow_threshold:
            return "green"
        if self.density < self.red_threshold:
            return "yellow"
        return "red"

    def update_density(self, new_density: int) -> None:
        self.density = int(new_density)
        self.status = self.classify()


# In-memory store of Zone objects (MVP seed data)
zones: Dict[str, Zone] = {
    "Z1": Zone(id="Z1", name="Zone 1", density=0, status="green", capacity=100),
    "Z2": Zone(id="Z2", name="Zone 2", density=0, status="green", capacity=100),
    "Z3": Zone(id="Z3", name="Zone 3", density=0, status="green", capacity=100),
    "Z4": Zone(id="Z4", name="Zone 4", density=0, status="green", capacity=100),
}

_lock = threading.RLock()


# Direct connections between zones (only directly connected neighbors)
# Format: zone_id -> list of neighbor zone_ids
zone_connections: Dict[str, List[str]] = {
    "Z1": ["Z2", "Z3"],
    "Z2": ["Z1", "Z4"],
    "Z3": ["Z1"],
    "Z4": ["Z2"],
}


def get_zone(zone_id: str) -> Optional[Zone]:
    """Return the Zone object for a given id, or None if not found."""
    with _lock:
        return zones.get(zone_id)


def update_density(zone_id: str, density: int) -> tuple[Optional[Zone], Optional[str], bool]:
    """Update one zone atomically and return (zone, previous_status, changed)."""
    with _lock:
        zone = zones.get(zone_id)
        if zone is None:
            return None, None, False
        previous_status = zone.status
        zone.update_density(density)
        if zone.status != previous_status:
            zone.transition_number += 1
        return zone, previous_status, zone.status != previous_status


def get_direct_connected_zones(zone_id: str) -> List[Zone]:
    """Return a list of Zone objects that are directly connected to `zone_id`.

    If the zone has no recorded connections or doesn't exist, this returns an empty list.
    """
    with _lock:
        neighbor_ids = zone_connections.get(zone_id, [])
        return [zones[nid] for nid in neighbor_ids if nid in zones]


def list_zone_states() -> List[Dict]:
    """Return serializable summary of all zones for easy inspection or API responses."""
    with _lock:
        return [
            {
                "id": z.id,
                "name": z.name,
                "density": z.density,
                "status": z.status,
                "capacity": z.capacity,
                "yellow_threshold": z.yellow_threshold,
                "red_threshold": z.red_threshold,
            }
            for z in zones.values()
        ]


def update_settings(
    zone_id: str,
    capacity: int,
    yellow_threshold: int,
    red_threshold: int,
) -> tuple[Optional[Zone], Optional[str], bool]:
    """Update zone limits atomically and return (zone, previous_status, changed)."""
    with _lock:
        zone = zones.get(zone_id)
        if zone is None:
            return None, None, False
        previous_status = zone.status
        zone.capacity = int(capacity)
        zone.yellow_threshold = int(yellow_threshold)
        zone.red_threshold = int(red_threshold)
        zone.status = zone.classify()
        if zone.status != previous_status:
            zone.transition_number += 1
        return zone, previous_status, zone.status != previous_status


def reset() -> None:
    """Reset all seeded zones to an empty green state for local demos/tests."""
    with _lock:
        for zone in zones.values():
            zone.update_density(0)
            zone.capacity = 100
            zone.yellow_threshold = 50
            zone.red_threshold = 80
            zone.transition_number = 0
