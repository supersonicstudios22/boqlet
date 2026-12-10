import re,sys
css=open(sys.argv[1],encoding='utf8').read().split('\n')
def block(start):
    out={};i=start
    while not css[i].startswith('}'):
        m=re.match(r'\s*(--[\w-]+):\s*([^;]+);',css[i])
        if m: out[m.group(1)]=m.group(2).strip()
        i+=1
    return out
def find(prefix):
    for i,l in enumerate(css):
        if l.startswith(prefix): return i
base=block(find(':root {')); light={**base,**block(find(':root:has([data-ui="technical"])'))}
dark_base={**base,**block(find('.dark {'))}; dark={**light,**dark_base,**block(find(':root.dark:has([data-ui="technical"])'))}
def resolve(t,v,d=0):
    v=t.get(v,v) if v.startswith('--') else v
    m=re.fullmatch(r'var\((--[\w-]+)\)',v)
    if m and d<10: return resolve(t,m.group(1),d+1)
    return v
def lum(h):
    h=h.lstrip('#'); h=''.join(c*2 for c in h) if len(h)==3 else h[:6]
    def ch(c):
        c=int(c,16)/255; return c/12.92 if c<=0.03928 else ((c+0.055)/1.055)**2.4
    r,g,b=(ch(h[i:i+2]) for i in (0,2,4)); return 0.2126*r+0.7152*g+0.0722*b
def ratio(a,b):
    la,lb=sorted((lum(a),lum(b)),reverse=True); return (la+0.05)/(lb+0.05)
fgs=[('--muted-foreground',4.5),('--warning',4.5),('--accent-text',4.5),('--link',4.5),('--status-derived',4.5),('--foreground',4.5),('--faint',3.0),('--border-strong',None)]
bgs=['--background','--panel','--tabbar','--control','--accent-tint','--viewport','--selection']
fail=0
for name,t in (('light',light),('dark',dark)):
    print(f'== {name}')
    for fg,need in fgs:
        if need is None: continue
        row=[]
        for bg in bgs:
            a,b=resolve(t,fg),resolve(t,bg)
            if not (a.startswith('#') and b.startswith('#')): row.append(f'{bg}:?({a}/{b})'); continue
            r=ratio(a,b); ok=r>=need; fail+=not ok
            row.append(f"{bg[2:]}:{r:.2f}{'' if ok else ' FAIL'}")
        print(f'{fg[2:]:18} need {need}: '+'  '.join(row))
print('failures',fail)
