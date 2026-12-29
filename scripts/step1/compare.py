import json,sys
a,b=(json.load(open(p)) for p in sys.argv[1:3]);d=[];n=0
def w(x,y,p):
    global n
    if type(x)==dict==type(y) or isinstance(x,dict) and isinstance(y,dict):
        for k in sorted(set(x)|set(y)): w(x.get(k,'<absent>'),y.get(k,'<absent>'),p+'/'+k)
    elif isinstance(x,list) and isinstance(y,list) and len(x)==len(y):
        for i,(m,q) in enumerate(zip(x,y)): w(m,q,f'{p}[{i}]')
    else:
        n+=1
        if x!=y: d.append((p,str(x)[:120],str(y)[:120]))
w(a,b,'');print(f'{n} values compared, {len(d)} differences')
for x in d[:20]: print(' ',*x,sep=' | ')
