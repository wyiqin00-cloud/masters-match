"""Render all school profiles from the pathway, name, option and unit tables."""
import csv
import sys
from collections import defaultdict
from pathlib import Path
from hashlib import sha256
from urllib.parse import urlsplit

root = Path(__file__).resolve().parents[1]
write = '--write' in sys.argv

def read(path):
    with (root / 'data' / (path + '.csv')).open(encoding='utf-8-sig') as f:
        return list(csv.reader(f))[1:]

def save(name, lines):
    path = root / 'docs' / 'profiles' / (name + '.md')
    content = '\n'.join(lines).strip() + '\n'
    if write:
        path.parent.mkdir(exist_ok=True)
        path.write_text(content, encoding='utf-8')
    if path.read_text(encoding='utf-8') != content:
        raise ValueError('重新生成 ' + name)

def refs(urls):
    return ' '.join(f'[来源{i}]({s})' for i, s in enumerate(dict.fromkeys(urls.split()), 1))

def require(ok, key):
    if not ok:
        raise ValueError(key)

units = read('discovery/units')
schools = {r[0]: r[1] for r in units}
main, hold = read('entry/programs'), read('entry/hold')
all_rows = main + hold
meta, tracks = read('entry/names'), read('entry/tracks')
names = {tuple(x[:3]): x[3:] for x in meta}
keys = {tuple(r[:3]) for r in all_rows if r[3] != '排除'}
require(len(names) == len(meta) and keys == names.keys(), '项目名称遗漏或重复')
routes = {tuple(r[:4]) for r in all_rows if r[3] != '排除'}
options = defaultdict(list)
for row in tracks:
    key = tuple(row[:4])
    require(key in routes and row[4] and row[4:] not in options[key], row)
    options[key].append(row[4:])
for row in meta + tracks:
    require(row[-1] and all(urlsplit(link).scheme=='https' and urlsplit(link).hostname for link in row[-1].split()), row)
for key, (zh,en,ab,kind,src) in names.items():
    require(zh and en and kind, key)
    require('MBA' not in key[2].upper() and '125100' not in key[2], key)
require(any(r[6]=='DDIM' and r[0]=='S03' and 'DIDM' in r[7] for r in tracks), 'DDIM')
require(not any('DIDM' in r[6] for r in tracks), '误拼误作正式名称')
context = {r[0]:r[1:] for r in read('entry/schools')}
require(context.keys()==schools.keys(), '学校说明遗漏')
rows = defaultdict(lambda: defaultdict(list))
for r in all_rows:
    rows[tuple(r[:2])][r[2]].append(r)
require(set(rows) <= {(r[0],r[2]) for r in units}, '未知学院')
links = {'S08':'经管学院与数据科学学院上列项目共用宣传入口，金融学和数据科学各计一次。','S06':'金融科技 iMF 对应经济学院金融04，数据科学与工程 iMDS 对应国际联合学院大数据技术与工程00。','S26':'精算学见保险学院，研究院名称不能证明有独立报名代码。'}
def ident(k,u):
    return {'深圳研究生院':'深圳研究生院 → 汇丰商学院'}.get(u,u) if k=='S02' else u

def status(r):
    return '待核' if r[5]=='隔离' else r[5]

def tree(label, children, prefix=''):
    result = [label]
    for i,(name, sub) in enumerate(children):
        last = i == len(children)-1
        result += tree(prefix+('└─ ' if last else '├─ ')+name, sub, prefix+('   ' if last else '│  '))
    return result

def subjects(k,u,p):
    zh,en,ab,kind,src = names[k,u,p]
    title = p + (' · '+zh if p[0].isascii() else '')
    if ab and ab not in p.split() and ab!=p:
        title += ' ['+ab+']'
    return title

def optionline(opt):
    zh,en,ab,other,basis,source = opt
    return zh + (' · '+ab if ab else '')

idx=['# 亚洲与澳洲项目手册','',
     '2026-12-18　[申请详情与轮次](../details/README.md) · [简称反查](aliases.md) · [查英文名和简称](../../data/entry/names.csv) · [查方向和别名](../../data/entry/tracks.csv) · [逐条核对申请路径](../entry.md)','',
     '先选学校，再看学院下的申请路径。树中方括号为检索简称。原文和检索译名的区别见各项目名称说明。待核项、旧年度和排除项均不能自动推荐。','',
     '项目按同校、同单位、同名称合并展示。路径按申请方式分列。方向按路径挂接，可能重复。合作入口也算单位。','',
     '| 学校 | 单位 | 当届路径 | 通用路径 | 待核路径 | 有记录的方向与选项 |','|---|---:|---:|---:|---:|---:|']
alias_rows=set()
rendered=set()
for k,school in schools.items():
    title,guide,check = context[k]
    college=[r for r in units if r[0]==k]
    counts=[sum(r[0]==k and status(r)==s and r[3]!='排除' for r in all_rows) for s in ['当届','通用','待核']]
    num=len({(r[1],r[2],r[4]) for r in tracks if r[0]==k})
    idx.append(f'| [{school} · {title}]({k}.md) | {len(college)} | {counts[0]} | {counts[1]} | {counts[2]} | {num} |')
    doc=[f'# {school} · {title}','','[返回全部学校](README.md) · [资料口径](../../data/entry/README.md) · 2026-12-18','',
         guide,'',f'当届路径 {counts[0]} 条，通用依据 {counts[1]} 条，待核 {counts[2]} 条。2027 代表入学年，报名可能已截止。空缺方向表示未取得明细。','']
    if k=='S02':
        doc+=['[北大院系与培养资料原详表](../pku-profile.md)','']
    branches=[]
    detail=[]
    for _,_,u,lower,_,_,src in college:
        heading=ident(k,u)
        detail+=['## '+heading,'']
        if lower:
            detail+=['院内单位或领域　'+lower,'']
        branch=[]
        for p,items in rows[k,u].items():
            active=[r for r in items if r[3]!='排除']
            if not active:
                continue
            key=k,u,p
            rendered.add(key)
            anchor='item-'+sha256('|'.join(key).encode()).hexdigest()[:12]
            detail.append(f'<a id="{anchor}"></a>')
            zh,en,ab,basis,source=names[key]
            title=subjects(k,u,p)
            visible_state = '仅待核' if all(r[5]=='隔离' for r in active) else ''
            def index_alias(short, english, direction='', note=''):
                if short:
                    alias_rows.add((short,english,school,heading,p,direction,' · '.join(filter(None,[visible_state,note])),f'{k}.md#{anchor}'))
            index_alias(ab,en,note=basis)
            leaves=[]
            detail+=['### '+title,'',f'{en} · {basis} · [名称线索]({source})','']
            for r in active:
                opts=options[tuple(r[:4])]
                label=f'{status(r)} · {r[3]} · {r[4]}' if r[3]!='待核' else '待核 · '+r[4]
                leaves.append((label,[(optionline(o),[]) for o in opts]))
                detail += [f'- **{label}**　{r[6].rstrip("。")}。{refs(r[7])}']
                for opt in opts:
                    z,e,abbr,alias,kind,urls=opt
                    index_alias(abbr,e,z,kind)
                    if alias:
                        index_alias(alias,e,z,'转查 '+abbr)
                    parts=' · '.join(x for x in (z,e,abbr,alias,kind) if x)
                    detail.append('  - '+parts+' '+refs(urls))
            branch.append((title,leaves))
            detail.append('')
        if not branch:
            require(k in links,u)
            branch=[(links[k],[])]
            detail += [links[k]+' '+refs(src),'']
        branches.append((heading,branch))
    doc+=['## 院系、项目与申请途径','','```text',*tree(school,branches),'```','']+detail
    doc+=['## 筛选和核验','',check,'']
    for r in hold:
        if r[0]==k and r[3]=='排除':
            doc+=['- 排除 '+r[1]+' · '+r[2]+'。'+r[6]+'。'+refs(r[7])]
    save(k,doc)
require(rendered==keys,'详情页遗漏')
require(all(r[5]=='隔离' for r in hold), '隔离表状态')
# The source page must be attached to the route being rendered.
for row in hold:
    require(all(urlsplit(link).scheme=='https' and urlsplit(link).hostname for link in row[7].split()), row)
gaps=['# 待核路径','','[逐校手册](README.md) · 已排除项目另看[隔离表](../../data/entry/hold.csv)。同一项目若有已核推免与未核统考，仅在这里列统考。','',
      '| 学校 | 单位 | 项目 | 入学期和路径 | 需核对的内容 |','|---|---|---|---|---|']
for k,u,p,t,y,group,n,src,d in sorted(hold):
    if t!='排除':
        gaps.append(f'| [{schools[k]}]({k}.md) | {u} | {p} | {y} · {t} | {n} {refs(src)} |')
save('pending',gaps)
idx.insert(4,'[逐项待核清单](pending.md) · 禁止将待核行用于自动推荐。\n')
save('README',idx)
index=['# 简称与方向反查','','[学校总表](README.md) · 搜索简称后点击对应项目。重名时先核对学校和学院。检索译名和通用简称须回到招生页确认后再用于网申。待核条目也可检索。','',
       '| 简称或输入 | 英文 | 学校和单位 | 项目或方向 | 依据 |','|---|---|---|---|---|']
for abbr,en,school,heading,p,direction,note,link in sorted(alias_rows,key=lambda r:(r[0].casefold(),r)):
    label=p+(' → '+direction if direction else '')
    index.append(f'| {abbr} | {en} | {school} · {heading} | [{label}]({link}) | {note} |')
save('aliases',index)
print(len(schools),'schools',len(names),'names',len(tracks),'options by route')
