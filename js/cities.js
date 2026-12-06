/* ==========================================================================
   HIGHWAY CITIES & INTERCHANGE ROUTE CONTROLLER
   - 5 Distinct Named Cities with speed limits, cash multipliers & themes
   - Deterministic highway interchange scheduling with visit suppression
   - Seamless C1/C3 raised-cosine curvature lobes & analytical heading integral
   - Smooth elevation ramps, dynamic road bounds, and route lifecycle events
   ========================================================================== */

(function (root) {
  'use strict';

  const FIRST_EXIT_S = 950;
  const EXIT_STEP_S = 1950;
  const EXIT_JITTER_HALF = 120;
  const EXIT_SUPPRESS_BUFFER = 450;

  const RAMP_IN_LEN = 340;
  const CITY_LEN = 1420;
  const RAMP_OUT_LEN = 320;
  const TOTAL_VISIT_LEN = RAMP_IN_LEN + CITY_LEN + RAMP_OUT_LEN; // 2080m

  const EXIT_LANE_CENTER_D = 9.25;
  const MERGE_LANE_CENTER_D = 9.25;

  const HIGHWAY_TUNNEL_FIRST_S = 3550;
  const HIGHWAY_TUNNEL_STEP_S = 3400;
  const HIGHWAY_TUNNEL_LEN = 240;

  const HIGHWAY_OVERPASS_FIRST_S = 1720;
  const HIGHWAY_OVERPASS_STEP_S = 1700;

  const CITIES = [
    {
      id: 'bayview',
      name: 'Metro Bayview',
      subtitle: 'Coastal Financial District',
      speedLimitKmh: 80,
      cashMult: 1.35,
      theme: 'bay',
      accentHex: '#38bdf8',
      accentColor: 0x38bdf8,
      secondaryColor: 0x0ea5e9,
      skylineColor: 0x1e3a5f,
      windowColor: '#7dd3fc',
      description: 'Glass skyscrapers, coastal bay shimmer, suspension towers & palms'
    },
    {
      id: 'neon_harbor',
      name: 'Neon Harbor',
      subtitle: 'Cybernetic Port & Docklands',
      speedLimitKmh: 75,
      cashMult: 1.35,
      theme: 'neon',
      accentHex: '#e879f9',
      accentColor: 0xe879f9,
      secondaryColor: 0x22d3ee,
      skylineColor: 0x1e1b4b,
      windowColor: '#f0abfc',
      description: 'Glowing cyan/magenta billboards, monorail arches & harbor cranes'
    },
    {
      id: 'sunbelt_mesa',
      name: 'Gold Coast Mesa',
      subtitle: 'Sunbelt Resort & Canyon Corridor',
      speedLimitKmh: 85,
      cashMult: 1.35,
      theme: 'mesa',
      accentHex: '#fbbf24',
      accentColor: 0xfbbf24,
      secondaryColor: 0xf97316,
      skylineColor: 0x451a03,
      windowColor: '#fde68a',
      description: 'Art-deco resort towers, palm boulevards, stadium lights & red-rock mesas'
    },
    {
      id: 'spire_core',
      name: 'Downtown Spire',
      subtitle: 'Supertall Financial Canyon',
      speedLimitKmh: 70,
      cashMult: 1.35,
      theme: 'downtown',
      accentHex: '#60a5fa',
      accentColor: 0x60a5fa,
      secondaryColor: 0x818cf8,
      skylineColor: 0x1e293b,
      windowColor: '#bae6fd',
      description: 'Supertall needle spires, overhead glass skybridges & lit underpasses'
    },
    {
      id: 'alpine_port',
      name: 'Northport Oaks',
      subtitle: 'Nordic Timber & Alpine Viaduct',
      speedLimitKmh: 80,
      cashMult: 1.35,
      theme: 'alpine',
      accentHex: '#34d399',
      accentColor: 0x34d399,
      secondaryColor: 0x2dd4bf,
      skylineColor: 0x1c2b26,
      windowColor: '#fde047',
      description: 'Nordic timber/glass towers, clock tower, mountain viaducts & conifers'
    }
  ];

  function hash01(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // Base highway curvature, heading, elevation & slope (C-infinity smooth)
  function baseCurvature(s) {
    return (
      0.00155 * Math.sin(s * 0.0022) +
      0.00105 * Math.sin(s * 0.0047 + 1.1) +
      0.00068 * Math.sin(s * 0.0083 + 2.4) +
      0.00032 * Math.sin(s * 0.0131 + 0.6)
    );
  }

  function baseHeading(s) {
    return (
      (-0.00155 / 0.0022) * Math.cos(s * 0.0022) +
      (-0.00105 / 0.0047) * Math.cos(s * 0.0047 + 1.1) +
      (-0.00068 / 0.0083) * Math.cos(s * 0.0083 + 2.4) +
      (-0.00032 / 0.0131) * Math.cos(s * 0.0131 + 0.6)
    );
  }

  function baseElevation(s) {
    return (
      3.4 * Math.sin(s * 0.0022) +
      1.7 * Math.sin(s * 0.0041 + 0.9)
    );
  }

  function baseSlope(s) {
    return (
      3.4 * 0.0022 * Math.cos(s * 0.0022) +
      1.7 * 0.0041 * Math.cos(s * 0.0041 + 0.9)
    );
  }

  // Raised-cosine curvature lobe:
  // kappa_lobe(s) = (K/2) * (1 - cos(2*pi*(s-a)/L)) on [a, a+L], 0 elsewhere
  function evalLobeCurvature(lobe, s) {
    const u = s - lobe.a;
    if (u <= 0 || u >= lobe.L) return 0;
    return (lobe.K * 0.5) * (1 - Math.cos((2 * Math.PI * u) / lobe.L));
  }

  // Exact analytical heading integral of kappa_lobe(s):
  // delta_theta(s) = (K/2) * ((s-a) - (L/(2*pi))*sin(2*pi*(s-a)/L)) for a < s < a+L
  //                = K * L / 2 for s >= a+L, 0 for s <= a
  function evalLobeHeading(lobe, s) {
    const u = s - lobe.a;
    if (u <= 0) return 0;
    if (u >= lobe.L) return lobe.K * lobe.L * 0.5;
    return (lobe.K * 0.5) * (u - (lobe.L / (2 * Math.PI)) * Math.sin((2 * Math.PI * u) / lobe.L));
  }

  // Smooth C1 raised-cosine elevation ramp/dip for a visit
  // Drops -4.4m smoothly across rampIn, stays -4.4m in city, climbs +4.4m back across rampOut
  function evalVisitElevation(visit, s) {
    if (s <= visit.forkS || s >= visit.endS) return 0;
    const drop = visit.elevDrop;
    if (s < visit.rampInEndS) {
      const u = (s - visit.forkS) / RAMP_IN_LEN;
      return drop * 0.5 * (1 - Math.cos(Math.PI * u));
    }
    if (s < visit.cityEndS) {
      return drop;
    }
    const u = (s - visit.cityEndS) / RAMP_OUT_LEN;
    return drop * 0.5 * (1 + Math.cos(Math.PI * u));
  }

  function evalVisitSlope(visit, s) {
    if (s <= visit.forkS || s >= visit.endS) return 0;
    const drop = visit.elevDrop;
    if (s < visit.rampInEndS) {
      const u = (s - visit.forkS) / RAMP_IN_LEN;
      return drop * 0.5 * (Math.PI / RAMP_IN_LEN) * Math.sin(Math.PI * u);
    }
    if (s < visit.cityEndS) {
      return 0;
    }
    const u = (s - visit.cityEndS) / RAMP_OUT_LEN;
    return -drop * 0.5 * (Math.PI / RAMP_OUT_LEN) * Math.sin(Math.PI * u);
  }

  function cloneCityPublic(city) {
    if (!city) return null;
    return {
      id: city.id,
      name: city.name,
      subtitle: city.subtitle,
      speedLimitKmh: city.speedLimitKmh,
      cashMult: city.cashMult,
      accentHex: city.accentHex,
      theme: city.theme
    };
  }

  function getRawExitSlot(slot) {
    const k = Math.max(0, Math.floor(slot || 0));
    const jitter = k === 0 ? 0 : Math.round((hash01(k * 19.7 + 4.3) - 0.5) * 2 * EXIT_JITTER_HALF);
    const exitS = FIRST_EXIT_S + k * EXIT_STEP_S + jitter;
    const city = CITIES[k % CITIES.length];
    return {
      slot: k,
      exitS,
      city
    };
  }

  function buildVisitLobes(forkS, cityIndex) {
    // Alternating gentle urban flavor while always peeling RIGHT (+K) off the highway first
    const urbanSign = cityIndex % 2 === 0 ? 1 : -1;
    // Net heading change sum(K*L/2) kept balanced so highway stays close to compass direction:
    // rampIn: +0.96 - 0.60 = +0.36 rad right toward skyline
    // city (3 sweeping boulevard bends): -0.72*s + 0.84*s - 0.60*s = -0.48*s
    // rampOut: smoothly returns back toward highway
    const kCity1 = -0.0060 * urbanSign;
    const kCity2 = 0.0066 * urbanSign;
    const kCity3 = -0.0054 * urbanSign;
    const cityNet = (kCity1 * 240 + kCity2 * 254 + kCity3 * 240) * 0.5;
    const rampInNet = (0.0112 * 170 - 0.0080 * 150) * 0.5; // +0.352 rad
    // Choose rampOut curvature so total visit net heading deflection is gentle (~0 rad)
    const desiredRampOutNet = -(rampInNet + cityNet);
    const kRampOut = clamp((2 * desiredRampOutNet) / 260, -0.0115, 0.0115);

    return [
      // rampIn [forkS, forkS + 340]: sweeping right turn off highway + S-align into boulevard
      { a: forkS + 8, L: 170, K: 0.0112, zone: 'ramp_in' },
      { a: forkS + 182, L: 150, K: -0.0080, zone: 'ramp_in' },
      // city [forkS + 340, forkS + 1760]: 3 sweeping downtown boulevard bends
      { a: forkS + 430, L: 240, K: kCity1, zone: 'city' },
      { a: forkS + 810, L: 254, K: kCity2, zone: 'city' },
      { a: forkS + 1230, L: 240, K: kCity3, zone: 'city' },
      // rampOut [forkS + 1760, forkS + 2080]: sweeping banked expressway on-ramp turn
      { a: forkS + 1790, L: 260, K: kRampOut, zone: 'ramp_out' }
    ];
  }

  class CityRouteController {
    constructor() {
      this.resetRoute();
    }

    resetRoute() {
      this.activeVisit = null;
      this.completedVisits = [];
      this.pendingEvents = [];
      this.skippedSlots = {};
    }

    _allVisits() {
      if (!this.activeVisit) return this.completedVisits;
      return this.completedVisits.concat([this.activeVisit]);
    }

    _findVisitAt(s) {
      if (this.activeVisit && s >= this.activeVisit.forkS && s < this.activeVisit.endS) {
        return this.activeVisit;
      }
      for (let i = 0; i < this.completedVisits.length; i++) {
        const v = this.completedVisits[i];
        if (s >= v.forkS && s < v.endS) return v;
      }
      return null;
    }

    _isSlotSuppressed(exitS) {
      const visits = this._allVisits();
      for (let i = 0; i < visits.length; i++) {
        const v = visits[i];
        if (exitS >= v.forkS - EXIT_SUPPRESS_BUFFER && exitS <= v.endS + EXIT_SUPPRESS_BUFFER) {
          return true;
        }
      }
      return false;
    }

    _findNextValidSlot(minS) {
      let slot = minS <= FIRST_EXIT_S - 300
        ? 0
        : Math.max(0, Math.floor((minS - FIRST_EXIT_S) / EXIT_STEP_S) - 1);
      let guard = 0;
      while (guard < 200) {
        const info = getRawExitSlot(slot);
        if (info.exitS >= minS && !this._isSlotSuppressed(info.exitS)) {
          return info;
        }
        slot++;
        guard++;
      }
      return getRawExitSlot(slot);
    }

    _findActiveOrRecentExitForMerge(s) {
      // Check if s falls in a highway on-ramp merge window [exitS + 180, exitS + 430]
      // for a non-suppressed highway interchange that the player drove past
      let slot = s <= FIRST_EXIT_S
        ? 0
        : Math.max(0, Math.floor((s - FIRST_EXIT_S) / EXIT_STEP_S) - 1);
      for (let k = Math.max(0, slot - 1); k <= slot + 2; k++) {
        const info = getRawExitSlot(k);
        if (this._isSlotSuppressed(info.exitS)) continue;
        if (s >= info.exitS + 180 && s <= info.exitS + 430) {
          return info;
        }
      }
      return null;
    }

    _findExitSlipWindowAt(s) {
      // Check if s is inside a highway exit slip-lane window [exitS - 280, exitS + 20]
      let slot = s <= FIRST_EXIT_S
        ? 0
        : Math.max(0, Math.floor((s - FIRST_EXIT_S) / EXIT_STEP_S) - 1);
      for (let k = Math.max(0, slot - 1); k <= slot + 2; k++) {
        const info = getRawExitSlot(k);
        // Note: if the player committed THIS exit, keep its slip window active up to visit.forkS!
        const committedVisit = this._findVisitNearExitSlot(info.slot);
        if (committedVisit) {
          if (s >= info.exitS - 280 && s <= committedVisit.forkS) {
            return { info, committedVisit };
          }
          continue;
        }
        if (this._isSlotSuppressed(info.exitS)) continue;
        if (s >= info.exitS - 280 && s <= info.exitS + 75) {
          return { info, committedVisit: null };
        }
      }
      return null;
    }

    _findVisitNearExitSlot(slot) {
      if (this.activeVisit && this.activeVisit.slot === slot) return this.activeVisit;
      for (let i = 0; i < this.completedVisits.length; i++) {
        if (this.completedVisits[i].slot === slot) return this.completedVisits[i];
      }
      return null;
    }

    _finalizeVisitIfNeeded(playerS) {
      if (this.activeVisit && playerS >= this.activeVisit.endS) {
        const finished = this.activeVisit;
        finished.completed = true;
        this.completedVisits.push(finished);
        this.activeVisit = null;
        this.pendingEvents.push({
          type: 'city_complete',
          city: cloneCityPublic(finished.city)
        });
      }
    }

    getCurvature(s) {
      const currS = s || 0;
      let k = baseCurvature(currS);
      const visits = this._allVisits();
      for (let i = 0; i < visits.length; i++) {
        const v = visits[i];
        if (currS <= v.forkS || currS >= v.endS) continue;
        for (let j = 0; j < v.lobes.length; j++) {
          k += evalLobeCurvature(v.lobes[j], currS);
        }
      }
      return k;
    }

    getHeading(s) {
      const currS = s || 0;
      let h = baseHeading(currS);
      const visits = this._allVisits();
      for (let i = 0; i < visits.length; i++) {
        const v = visits[i];
        if (currS <= v.forkS) continue;
        for (let j = 0; j < v.lobes.length; j++) {
          h += evalLobeHeading(v.lobes[j], currS);
        }
      }
      return h;
    }

    getElevation(s) {
      const currS = s || 0;
      let e = baseElevation(currS);
      const visits = this._allVisits();
      for (let i = 0; i < visits.length; i++) {
        const v = visits[i];
        if (currS <= v.forkS || currS >= v.endS) continue;
        e += evalVisitElevation(v, currS);
      }
      return e;
    }

    getSlope(s) {
      const currS = s || 0;
      let sl = baseSlope(currS);
      const visits = this._allVisits();
      for (let i = 0; i < visits.length; i++) {
        const v = visits[i];
        if (currS <= v.forkS || currS >= v.endS) continue;
        sl += evalVisitSlope(v, currS);
      }
      return sl;
    }

    isInsideAnyVisit(s, bufferBefore, bufferAfter) {
      const b0 = bufferBefore || 0;
      const b1 = bufferAfter || 0;
      const visits = this._allVisits();
      for (let i = 0; i < visits.length; i++) {
        const v = visits[i];
        if (s >= v.forkS - b0 && s <= v.endS + b1) return v;
      }
      return null;
    }

    isNearInterchange(s, beforeM, afterM) {
      const b = beforeM !== undefined ? beforeM : 360;
      const a = afterM !== undefined ? afterM : 480;
      let slot = s <= FIRST_EXIT_S
        ? 0
        : Math.max(0, Math.floor((s - FIRST_EXIT_S) / EXIT_STEP_S) - 1);
      for (let k = Math.max(0, slot - 1); k <= slot + 2; k++) {
        const info = getRawExitSlot(k);
        if (this._isSlotSuppressed(info.exitS) && !this._findVisitNearExitSlot(info.slot)) continue;
        if (s >= info.exitS - b && s <= info.exitS + a) return info;
      }
      return null;
    }

    _resolveTunnelSlot(k) {
      let tStart = HIGHWAY_TUNNEL_FIRST_S + k * HIGHWAY_TUNNEL_STEP_S;
      // Deterministically shift out of any highway interchange window (raw slots)
      let guard = 0;
      while (guard < 4) {
        const slot = Math.max(0, Math.floor((tStart - FIRST_EXIT_S) / EXIT_STEP_S));
        let shifted = false;
        for (let m = Math.max(0, slot - 1); m <= slot + 2; m++) {
          const raw = getRawExitSlot(m);
          if (tStart + HIGHWAY_TUNNEL_LEN >= raw.exitS - 450 && tStart <= raw.exitS + 520) {
            tStart = raw.exitS + 560;
            shifted = true;
            break;
          }
        }
        if (!shifted) break;
        guard++;
      }
      return { startS: tStart, endS: tStart + HIGHWAY_TUNNEL_LEN, urban: false, slot: k };
    }

    getHighwayTunnelAt(s) {
      const currS = s || 0;
      if (currS < HIGHWAY_TUNNEL_FIRST_S - 200) return null;
      const visit = this._findVisitAt(currS);
      if (visit) {
        // Downtown Spire features a lit cut-and-cover underpass tunnel inside the city
        if (visit.city.id === 'spire_core') {
          const tStart = visit.rampInEndS + 520;
          const tEnd = tStart + 160;
          if (currS >= tStart && currS <= tEnd) {
            return { startS: tStart, endS: tEnd, urban: true, city: visit.city };
          }
        }
        return null;
      }
      const slot = Math.max(0, Math.floor((currS - HIGHWAY_TUNNEL_FIRST_S) / HIGHWAY_TUNNEL_STEP_S));
      for (let k = Math.max(0, slot - 1); k <= slot + 1; k++) {
        const tun = this._resolveTunnelSlot(k);
        if (this.isInsideAnyVisit(tun.startS + HIGHWAY_TUNNEL_LEN * 0.5, 220, 220)) continue;
        if (currS >= tun.startS && currS <= tun.endS) {
          return tun;
        }
      }
      return null;
    }

    getNearbyHighwayTunnel(s, rangeAhead, rangeBehind) {
      const currS = s || 0;
      const ahead = rangeAhead || 700;
      const behind = rangeBehind || 180;
      const res = [];
      const minSlot = Math.max(0, Math.floor((currS - behind - HIGHWAY_TUNNEL_FIRST_S) / HIGHWAY_TUNNEL_STEP_S) - 1);
      const maxSlot = Math.max(0, Math.floor((currS + ahead - HIGHWAY_TUNNEL_FIRST_S) / HIGHWAY_TUNNEL_STEP_S) + 1);
      for (let k = minSlot; k <= maxSlot; k++) {
        const tun = this._resolveTunnelSlot(k);
        if (tun.endS < currS - behind || tun.startS > currS + ahead) continue;
        if (this.isInsideAnyVisit(tun.startS + HIGHWAY_TUNNEL_LEN * 0.5, 220, 220)) continue;
        res.push(tun);
      }
      // Also check urban underpass in spire_core
      const visits = this._allVisits();
      for (let i = 0; i < visits.length; i++) {
        const v = visits[i];
        if (v.city.id !== 'spire_core') continue;
        const tStart = v.rampInEndS + 520;
        const tEnd = tStart + 160;
        if (tEnd >= currS - behind && tStart <= currS + ahead) {
          res.push({ startS: tStart, endS: tEnd, urban: true, slot: 1000 + v.slot });
        }
      }
      return res;
    }

    isOverpassAt(s) {
      const currS = s || 0;
      const visit = this._findVisitAt(currS);
      if (visit) {
        if (currS >= visit.rampInEndS && currS < visit.cityEndS) {
          // Urban skybridges in city
          const skyPositions = visit.city.id === 'spire_core'
            ? [visit.rampInEndS + 260, visit.rampInEndS + 860, visit.rampInEndS + 1180]
            : [visit.rampInEndS + 440, visit.rampInEndS + 1020];
          for (let i = 0; i < skyPositions.length; i++) {
            if (Math.abs(currS - skyPositions[i]) < 7.5) return true;
          }
        }
        return false;
      }
      // Interchange overpass at exitS + 95
      const nearInt = this.isNearInterchange(currS, 0, 140);
      if (nearInt && !this._findVisitNearExitSlot(nearInt.slot) && Math.abs(currS - (nearInt.exitS + 95)) < 8.5) {
        return true;
      }
      // Periodic highway overpasses
      if (currS >= HIGHWAY_OVERPASS_FIRST_S - 100) {
        const slot = Math.max(0, Math.floor((currS - HIGHWAY_OVERPASS_FIRST_S) / HIGHWAY_OVERPASS_STEP_S));
        for (let k = Math.max(0, slot - 1); k <= slot + 1; k++) {
          const bs = HIGHWAY_OVERPASS_FIRST_S + k * HIGHWAY_OVERPASS_STEP_S;
          if (this.isNearInterchange(bs, 350, 450)) continue;
          if (this.isInsideAnyVisit(bs, 220, 220)) continue;
          if (this.getHighwayTunnelAt(bs)) continue;
          if (Math.abs(currS - bs) < 8.5) return true;
        }
      }
      return false;
    }

    getZoneInfo(s) {
      const currS = s || 0;
      const visit = this._findVisitAt(currS);
      const tunnel = this.getHighwayTunnelAt(currS);
      const underOverpass = this.isOverpassAt(currS);

      if (!visit) {
        return {
          zone: 'highway',
          city: null,
          progress01: 0,
          inTunnel: !!tunnel,
          underOverpass
        };
      }

      let zone = 'city';
      let progress01 = 0;
      if (currS < visit.rampInEndS) {
        zone = 'ramp_in';
        progress01 = clamp((currS - visit.forkS) / RAMP_IN_LEN, 0, 1);
      } else if (currS < visit.cityEndS) {
        zone = 'city';
        progress01 = clamp((currS - visit.rampInEndS) / CITY_LEN, 0, 1);
      } else {
        zone = 'ramp_out';
        progress01 = clamp((currS - visit.cityEndS) / RAMP_OUT_LEN, 0, 1);
      }

      return {
        zone,
        city: cloneCityPublic(visit.city),
        progress01,
        inTunnel: !!tunnel,
        underOverpass
      };
    }

    getUpcomingExitInfo(s) {
      const currS = s || 0;
      const visit = this._findVisitAt(currS);

      if (visit) {
        const nextSlot = this._findNextValidSlot(visit.endS + EXIT_SUPPRESS_BUFFER);
        return {
          slot: nextSlot.slot,
          exitS: nextSlot.exitS,
          distToExit: nextSlot.exitS - currS,
          inExitLaneWindow: false,
          inMergeWindow: false,
          mergeExitS: null,
          exitLaneCenterD: EXIT_LANE_CENTER_D,
          mergeLaneCenterD: MERGE_LANE_CENTER_D,
          city: cloneCityPublic(nextSlot.city)
        };
      }

      // While approaching or inside [exitS - 280, exitS + 20] (or up to forkS if committed),
      // keep that exit as the primary upcoming exit
      const nextSlot = this._findNextValidSlot(currS - 20);
      const distToExit = nextSlot.exitS - currS;
      const committedVisit = this._findVisitNearExitSlot(nextSlot.slot);
      const slipEnd = committedVisit ? committedVisit.forkS : nextSlot.exitS + 20;
      const inExitLaneWindow = currS >= nextSlot.exitS - 280 && currS <= slipEnd;

      const mergeSlot = this._findActiveOrRecentExitForMerge(currS);
      const inMergeWindow = !!mergeSlot;

      return {
        slot: nextSlot.slot,
        exitS: nextSlot.exitS,
        distToExit,
        inExitLaneWindow,
        inMergeWindow,
        mergeExitS: mergeSlot ? mergeSlot.exitS : null,
        exitLaneCenterD: EXIT_LANE_CENTER_D,
        mergeLaneCenterD: MERGE_LANE_CENTER_D,
        city: cloneCityPublic(nextSlot.city)
      };
    }

    getRoadBounds(s) {
      const currS = s || 0;
      const curv = this.getCurvature(currS);
      const visit = this._findVisitAt(currS);

      if (!visit) {
        let minD = -8.55;
        let maxD = 9.55;
        let shoulderLeftD = -7.25;
        let shoulderRightD = 7.25;
        let hasExitLane = false;
        let hasMergeLane = false;

        const slipWin = this._findExitSlipWindowAt(currS);
        if (slipWin) {
          const exS = slipWin.info.exitS;
          if (slipWin.committedVisit) {
            // Committed exit: widen smoothly from exS - 280 .. exS - 220 and stay wide until forkS
            const w = smoothstep(exS - 280, exS - 220, currS);
            maxD = lerp(9.55, 13.25, w);
            shoulderRightD = lerp(7.25, 11.35, w);
            hasExitLane = currS >= exS - 280 && currS <= slipWin.committedVisit.forkS;
          } else {
            // Uncommitted highway pass-by: open over [exS - 280, exS - 220], stay wide to exS + 20, taper back over exS + 20 .. exS + 75
            const openW = smoothstep(exS - 280, exS - 220, currS);
            const closeW = 1 - smoothstep(exS + 20, exS + 75, currS);
            const w = Math.min(openW, closeW);
            maxD = lerp(9.55, 13.25, w);
            shoulderRightD = lerp(7.25, 11.35, w);
            hasExitLane = currS >= exS - 280 && currS <= exS + 20;
          }
        } else {
          const mergeInfo = this._findActiveOrRecentExitForMerge(currS);
          if (mergeInfo) {
            const exS = mergeInfo.exitS;
            const openW = smoothstep(exS + 180, exS + 220, currS);
            const closeW = 1 - smoothstep(exS + 380, exS + 430, currS);
            const w = Math.min(openW, closeW);
            maxD = lerp(9.55, 13.25, w);
            shoulderRightD = lerp(7.25, 11.35, w);
            hasMergeLane = true;
          }
        }

        const bankAngle = clamp(curv * 3.5, -0.04, 0.04);
        return {
          minD,
          maxD,
          shoulderLeftD,
          shoulderRightD,
          hasExitLane,
          exitLaneCenterD: EXIT_LANE_CENTER_D,
          hasMergeLane,
          mergeLaneCenterD: MERGE_LANE_CENTER_D,
          bankAngle,
          speedLimitKmh: 110,
          zone: 'highway'
        };
      }

      // Inside a visit: ramp_in, city, or ramp_out
      if (currS < visit.rampInEndS) {
        // Funnel maxD smoothly from 13.25 at forkS back to 8.85 over forkS..forkS+110
        const funnelT = smoothstep(visit.forkS, visit.forkS + 110, currS);
        const minD = lerp(-8.55, -8.15, funnelT);
        const maxD = lerp(13.25, 8.85, funnelT);
        const shoulderLeftD = lerp(-7.25, -7.55, funnelT);
        const shoulderRightD = lerp(11.35, 7.55, funnelT);

        // Smooth banking blend into sweeping off-ramp superelevation (up to +-0.08 rad)
        const enterRamp = smoothstep(visit.forkS, visit.forkS + 40, currS);
        const exitRamp = smoothstep(visit.rampInEndS - 45, visit.rampInEndS, currS);
        const rampBankGain = lerp(lerp(3.5, 6.95, enterRamp), 4.0, exitRamp);
        const bankAngle = clamp(curv * rampBankGain, -0.08, 0.08);

        return {
          minD,
          maxD,
          shoulderLeftD,
          shoulderRightD,
          hasExitLane: false,
          exitLaneCenterD: EXIT_LANE_CENTER_D,
          hasMergeLane: false,
          mergeLaneCenterD: MERGE_LANE_CENTER_D,
          bankAngle,
          speedLimitKmh: 80,
          zone: 'ramp_in'
        };
      }

      if (currS < visit.cityEndS) {
        const bankAngle = clamp(curv * 4.0, -0.05, 0.05);
        return {
          minD: -8.15,
          maxD: 8.85,
          shoulderLeftD: -7.55,
          shoulderRightD: 7.55,
          hasExitLane: false,
          exitLaneCenterD: EXIT_LANE_CENTER_D,
          hasMergeLane: false,
          mergeLaneCenterD: MERGE_LANE_CENTER_D,
          bankAngle,
          speedLimitKmh: visit.city.speedLimitKmh,
          zone: 'city'
        };
      }

      // ramp_out [visit.cityEndS, visit.endS]
      const outT = smoothstep(visit.endS - 120, visit.endS, currS);
      const minD = lerp(-8.15, -8.55, outT);
      const maxD = lerp(8.85, 9.55, outT);
      const shoulderLeftD = lerp(-7.55, -7.25, outT);
      const shoulderRightD = lerp(7.55, 7.25, outT);
      const enterOut = smoothstep(visit.cityEndS, visit.cityEndS + 40, currS);
      const exitOut = smoothstep(visit.endS - 45, visit.endS, currS);
      const rampOutGain = lerp(lerp(4.0, 6.95, enterOut), 3.5, exitOut);
      const bankAngle = clamp(curv * rampOutGain, -0.08, 0.08);

      return {
        minD,
        maxD,
        shoulderLeftD,
        shoulderRightD,
        hasExitLane: false,
        exitLaneCenterD: EXIT_LANE_CENTER_D,
        hasMergeLane: false,
        mergeLaneCenterD: MERGE_LANE_CENTER_D,
        bankAngle,
        speedLimitKmh: 80,
        zone: 'ramp_out'
      };
    }

    checkExitCommit(playerS, playerD) {
      this._finalizeVisitIfNeeded(playerS);
      if (this.activeVisit) {
        return { entered: false, city: null };
      }

      const nextSlot = this._findNextValidSlot(playerS - 25);
      if (
        playerS >= nextSlot.exitS - 55 &&
        playerS <= nextSlot.exitS + 18 &&
        playerD >= 7.35
      ) {
        const forkS = playerS + 20;
        const visit = {
          slot: nextSlot.slot,
          exitS: nextSlot.exitS,
          city: nextSlot.city,
          forkS,
          rampInEndS: forkS + RAMP_IN_LEN,
          cityEndS: forkS + RAMP_IN_LEN + CITY_LEN,
          endS: forkS + TOTAL_VISIT_LEN,
          elevDrop: -4.4,
          lobes: buildVisitLobes(forkS, nextSlot.slot),
          completed: false
        };
        this.activeVisit = visit;
        const pubCity = cloneCityPublic(visit.city);
        this.pendingEvents.push({
          type: 'city_enter',
          city: pubCity
        });
        return { entered: true, city: pubCity };
      }

      return { entered: false, city: null };
    }

    consumeRouteEvents(playerS) {
      this._finalizeVisitIfNeeded(playerS);
      if (this.pendingEvents.length === 0) return [];
      const out = this.pendingEvents.slice();
      this.pendingEvents.length = 0;
      return out;
    }
  }

  const api = {
    CITIES,
    FIRST_EXIT_S,
    EXIT_STEP_S,
    EXIT_JITTER_HALF,
    EXIT_SUPPRESS_BUFFER,
    RAMP_IN_LEN,
    CITY_LEN,
    RAMP_OUT_LEN,
    TOTAL_VISIT_LEN,
    EXIT_LANE_CENTER_D,
    MERGE_LANE_CENTER_D,
    CityRouteController,
    getRawExitSlot,
    baseCurvature,
    baseHeading,
    baseElevation,
    baseSlope
  };

  if (typeof window !== 'undefined') {
    window.HighwayCities = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root && (typeof window === 'undefined' || root !== window)) {
    root.HighwayCities = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
