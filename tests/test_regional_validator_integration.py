import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import validate_europe as europe_validator


class RegionalValidatorIntegrationTest(unittest.TestCase):
    def test_asia_public_csv_and_ignored_build_outputs_are_not_europe_private_artifacts(self):
        self.assertTrue(hasattr(europe_validator, "excluded_artifact"))
        self.assertFalse(europe_validator.excluded_artifact(ROOT / "data/entry/programs.csv"))
        self.assertFalse(europe_validator.excluded_artifact(ROOT / "data/discovery/units.csv"))
        self.assertFalse(europe_validator.excluded_artifact(ROOT / "build/unified-build.log"))
        self.assertTrue(europe_validator.excluded_artifact(ROOT / "private-workbook.xlsx"))
        self.assertTrue(europe_validator.excluded_artifact(ROOT / "unapproved-private.csv"))
        self.assertTrue(
            europe_validator.excluded_artifact(ROOT / "scripts/__pycache__/module.pyc")
        )


if __name__ == "__main__":
    unittest.main()
