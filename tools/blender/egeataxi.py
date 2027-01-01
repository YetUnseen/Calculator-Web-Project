"""The Egea as a taxi in Istanbul."""
import egea
from egea import L, W, H, WHEELS, BOX, PLATES, TRAFFIC, solid


def model(cell=0.011): return egea.model(cell, taxi=True)
