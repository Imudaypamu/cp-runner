# Largest sum of two different elements. One test fails on purpose: open CP Runner to see the diff.
n = int(input())
a = list(map(int, input().split()))
a.sort()
print(a[-1] + a[-1])   # bug: should be a[-1] + a[-2]
