"""Review D-46: a rule set's IDS input check (ids_check.py), evaluated on each run over the parsed models."""
from __future__ import annotations

import pytest

from ifc_boq import presets
from ifc_boq.ids_check import IdsError, check, parse_ids
from ifc_boq.pipeline import get_boq
from ifc_boq.rules import integrity

IDS = """<?xml version="1.0" encoding="UTF-8"?>
<ids xmlns="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <info><title>Walls say whether they are external</title></info>
  <specifications>
    <specification name="Walls: IsExternal" ifcVersion="IFC2X3 IFC4">
      <applicability minOccurs="0" maxOccurs="unbounded">
        <entity><name><simpleValue>IFCWALL</simpleValue></name></entity>
      </applicability>
      <requirements>
        <property cardinality="required">
          <propertySet><simpleValue>Pset_WallCommon</simpleValue></propertySet>
          <baseName><simpleValue>IsExternal</simpleValue></baseName>
        </property>
      </requirements>
    </specification>
    <specification name="Doors: no FireRating 'EI90'">
      <applicability><entity><name><simpleValue>IFCDOOR</simpleValue></name></entity></applicability>
      <requirements>
        <property cardinality="prohibited">
          <propertySet><simpleValue>Pset_DoorCommon</simpleValue></propertySet>
          <baseName><simpleValue>FireRating</simpleValue></baseName>
          <value><simpleValue>EI90</simpleValue></value>
        </property>
      </requirements>
    </specification>
  </specifications>
</ids>"""


def walls(doc):
    return [e for e in doc["elements"] if e.get("ifcClassBase") == "IfcWall" or e.get("ifcClass", "").startswith("IfcWall")]


def test_an_ids_requiring_isexternal_on_walls_reports_the_ones_without(duplex_parsed):
    doc = {**duplex_parsed, "elements": [dict(e) for e in duplex_parsed["elements"]]}
    w = walls(doc)
    assert w
    stripped = w[0]
    stripped["psets"] = {k: {p: v for p, v in props.items() if p != "IsExternal"} for k, props in stripped["psets"].items()}
    stripped["typePsets"] = {}
    found, notes = check(doc, IDS)
    walls_warning = next(x for x in found if x["params"]["specification"] == "Walls: IsExternal")
    assert stripped["id"] in walls_warning["guids"]
    assert walls_warning["params"]["applicable"] == len(w) and walls_warning["code"] == "ids"
    assert notes == []


def test_a_run_carries_the_ids_warning_and_a_bad_ids_is_a_rule_set_problem(duplex_parsed):
    rs, lib = presets.load_rule_set("as-modelled")
    doc = {**duplex_parsed, "elements": [dict(e, psets={k: {p: v for p, v in props.items() if p != "IsExternal"}
                                                        for k, props in e["psets"].items()}, typePsets={})
                                         for e in duplex_parsed["elements"]]}
    result = get_boq(doc, {**rs, "inputRequirements": {"ids": IDS, "fileName": "walls.ids"}},
                     [], [presets.load_dictionary("global-seed")], presets.resolution(), [], lib)
    ids = [w for w in result["warnings"] if w["code"] == "ids"]
    assert ids and ids[0]["params"]["count"] == len(walls(doc)) and ids[0]["params"]["model"] == "none"
    assert any("not well-formed" in p for p in integrity({**rs, "inputRequirements": {"ids": "<ids"}}))


def test_unsupported_facets_are_said_and_unsafe_documents_refused(duplex_parsed):
    classified = IDS.replace("<property cardinality=\"required\">", "<classification cardinality=\"required\"><system><simpleValue>Uniclass</simpleValue></system></classification><property cardinality=\"required\">")
    _, notes = check(duplex_parsed, classified)
    assert notes == ["IDS facets not checked by boqlet: classification"]
    with pytest.raises(IdsError):
        parse_ids('<!DOCTYPE x [<!ENTITY a "b">]><ids xmlns="http://standards.buildingsmart.org/IDS"/>')
    with pytest.raises(IdsError):
        parse_ids('<ids xmlns="http://standards.buildingsmart.org/IDS"><specifications/></ids>')
