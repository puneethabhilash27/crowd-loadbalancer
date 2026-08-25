from dataclasses import dataclass
from typing import Dict, List, Optional


@dataclass
class Zone:
    id: str
    name: str
    density: int = 0
    status: str = "green"
    capacity: int = 100

    def classify(self) -> str:
        """Classify zone according to fixed density thresholds.

        Rules (MVP):
        - green: density < 50
        - yellow: 50 <= density <= 79
        - red: density >= 80
        """
        if self.density < 50:
            return "green"
        if 50 <= self.density <= 79:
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
    return zones.get(zone_id)


def get_direct_connected_zones(zone_id: str) -> List[Zone]:
    """Return a list of Zone objects that are directly connected to `zone_id`.

    If the zone has no recorded connections or doesn't exist, this returns an empty list.
    """
    neighbor_ids = zone_connections.get(zone_id, [])
    return [zones[nid] for nid in neighbor_ids if nid in zones]


def list_zone_states() -> List[Dict]:
    """Return serializable summary of all zones for easy inspection or API responses."""
    return [
        {"id": z.id, "name": z.name, "density": z.density, "status": z.status, "capacity": z.capacity}
        for z in zones.values()
    ]
