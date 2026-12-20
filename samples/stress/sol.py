# Stress-testing tour (Premium): count pairs i < j with a[i] + a[j] == k.
# The two-pointer idea below forgets about equal values; gen.py + brute.py find a failing case.
n, k = map(int, input().split())
a = sorted(map(int, input().split()))
i, j, cnt = 0, n - 1, 0
while i < j:
    s = a[i] + a[j]
    if s == k:
        cnt += 1
        i += 1
        j -= 1
    elif s < k:
        i += 1
    else:
        j -= 1
print(cnt)
