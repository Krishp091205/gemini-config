import pytest
import sys
from pathlib import Path

def main():
    print("=" * 60)
    print(" Running Windows MasterAgent Test Suite ")
    print("=" * 60)
    
    root_dir = Path(__file__).resolve().parent
    sys.path.insert(0, str(root_dir))

    args = ["-v", "--tb=short", str(root_dir / "tests")]
    exit_code = pytest.main(args)
    
    print("=" * 60)
    if exit_code == 0:
        print(" ALL TESTS PASSED SUCCESSFULLY! ")
    else:
        print(f" TESTS COMPLETED WITH EXIT CODE: {exit_code}")
    print("=" * 60)
    sys.exit(exit_code)

if __name__ == "__main__":
    main()
