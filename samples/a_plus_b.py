# CP Runner tour: press Ctrl+Alt+R (or click "Run tests" above) to judge this file.
import sys


def main():
    data = sys.stdin.read().split()
    t = int(data[0])
    out = []
    for i in range(t):
        a, b = int(data[1 + 2 * i]), int(data[2 + 2 * i])
        out.append(str(a + b))
    print("\n".join(out))


main()
