# testlib-style checker (Premium): checker.py <input> <output> <answer>. Exit 0 = accepted.
# This one accepts any two numbers that add up to the target, in any order.
import sys

inp, out, ans = (open(p).read().split() for p in sys.argv[1:4])
target = int(inp[0])
try:
    x, y = map(int, out[:2])
except ValueError:
    print("expected two integers", file=sys.stderr)
    sys.exit(1)
if x + y != target:
    print(f"{x} + {y} != {target}", file=sys.stderr)
    sys.exit(1)
print("ok")
