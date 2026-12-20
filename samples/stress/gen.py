# Random small test. CP Runner passes the seed as the first argument.
import random
import sys

random.seed(int(sys.argv[1]) if len(sys.argv) > 1 else 1)
n = random.randint(1, 8)
k = random.randint(2, 10)
print(n, k)
print(*[random.randint(1, 6) for _ in range(n)])
