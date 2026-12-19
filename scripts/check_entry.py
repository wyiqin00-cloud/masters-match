"""Validate undergraduate entry evidence and render the stage-three school tree."""
import csv, io
from collections import defaultdict, Counter
from pathlib import Path
from urllib.parse import urlsplit
import sys

root = Path(__file__).resolve().parents[1]

def read(name):
    with (root / name).open(encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))

def require(value, note):
    if not value:
        raise ValueError(note)

units = read('data/discovery/units.csv')
schools = {r['ID']: r['学校'] for r in units}
valid = {(r['ID'],r['单位或入口']) for r in units}
rows = read('data/entry/programs.csv')
groups = defaultdict(lambda: defaultdict(list))
seen = set()
for r in rows:
    k,u,p,t = (r[x] for x in ['ID','招生单位或入口','项目或专业','路径'])
    require((k,u) in valid and all(r.values()), r)
    require((k,u,p,t) not in seen, r)
    seen.add((k,u,p,t))
    require(not any(x in p.upper() for x in ['MBA','DBA','高管','工商管理硕士','125100']), r)
    require(all(urlsplit(x).scheme == 'https' and urlsplit(x).hostname for x in r['来源'].split()), r)
    require(r['证据分组'] in ['当届','通用'], r)
    require((r['适用期']=='2027') == (r['证据分组']=='当届'), r)
    if k == 'S27' and r['适用期'] == '2027':
        require('125603' not in p and '工业工程与管理' not in p, '上财该专业要求工龄')
    groups[k][u].append(r)
require(set(groups) <= set(schools) and len(schools)==28, '范围漂移')
require(not any('兼读' in r['路径'] or '待核' in r['路径'] for r in rows), '主表混入未核路径')
review = defaultdict(list)
held = read('data/entry/hold.csv')
for r in held:
    k,u,p,t = (r[x] for x in ['ID','招生单位或入口','项目或专业','路径'])
    require((k,u) in valid and all(r.values()) and r['证据分组']=='隔离',r)
    require((k,u,p,t) not in seen,r)
    seen.add((k,u,p,t))
    if t != '排除':
        review[k,u].append(r)
require({r['ID'] for r in rows} == set(schools), '检查主表学校覆盖')
buffer=io.StringIO()
writer=csv.writer(buffer,lineterminator='\n')
writer.writerow(['ID','学校','单位或入口','主表路径数','隔离行数','下一步','学校线索'])
for unit in units:
    k,u=unit['ID'],unit['单位或入口']
    count=len(groups.get(k,{}).get(u,[]))
    pending=sum(r['ID']==k and r['招生单位或入口']==u for r in held)
    action='复核目录遗漏及当届条件' if count else '补招生入口或确认不独立招生'
    if pending: action+='，复查隔离项'
    if not count and not pending:
        action='合作或培养入口，见学校详表，避免重复计数'
    writer.writerow([k,schools[k],u,count,pending,action,unit['学校来源']])
coverage=root/'data/entry/coverage.csv'
if '--write' in sys.argv:
    coverage.write_text(buffer.getvalue(),encoding='utf-8')
require(coverage.read_text(encoding='utf-8')==buffer.getvalue(),'coverage stale')
# School coverage alone cannot catch an accidentally hidden college.
require(len(valid)==len(units), '重复单位')
for unit, title in [('数学科学学院','金融'),('经济学院','数字经济'),('光华管理学院','审计'),('深圳研究生院','企业管理')]:
    require(any(r['项目或专业'].startswith(title) for r in groups['S02'].get(unit,[])), unit)
require(len(groups['S03']) >= 9, '复旦招生单位缺失')
out=['# 本科升学项目树｜按学校与招生入口查阅','',
     '2026-12-18 · [逐校详表](profiles/README.md) · [英文和简称索引](profiles/aliases.md) · [申请路径明细](../data/entry/programs.csv) · [待核及排除](../data/entry/hold.csv) · [逐单位进度](../data/entry/coverage.csv) · [判定方法](../data/entry/README.md)','',
     '每个已识别单位都在树中。待核项仅供查漏，不用于推荐。推免须具备资格；通用页不证明当届开放。即使列入当年目录，报名也可能已经截止。学院与合作入口可能共享项目。','']
rendered=set()
for k,name in schools.items():
    out += [f'## {k} {name}','',f'[查看院系、项目、英文名与方向](profiles/{k}.md)','']
    if k=='S02':
        out+=['[北大院系、项目与方向详表](pku-profile.md) · 深圳研究生院下列商科项目由汇丰商学院培养。','']
    for unit in units:
        if unit['ID']!=k:
            continue
        u=unit['单位或入口']
        rendered.add((k,u))
        items=groups[k].get(u,[])
        label='深圳研究生院 → 汇丰商学院' if (k,u)==('S02','深圳研究生院') else u
        out += [f'### {label}','']
        for item in items:
            links=' '.join(f'[依据{j}]({url})' for j,url in enumerate(item['来源'].split(),1))
            out += [f"- **{item['项目或专业']}** · {item['路径']} · {item['适用期']}。{item['说明']}。{links}"]
        notes=defaultdict(list)
        for row in review[k,u]:
            notes[row['路径'],row['适用期'],row['说明'],row['来源']].append(row['项目或专业'])
        for (route,year,note,urls),titles in notes.items():
            refs=' '.join(f'[来源{j}]({url})' for j,url in enumerate(urls.split(),1))
            out.append(f"- **待核，暂不推荐** · {'、'.join(titles)}（{year}，{route}）。{note}。{refs}")
        if not items and not notes:
            link=unit['学校来源'].split()[0]
            out.append(f'[合作或培养关系见学校详表](profiles/{k}.md)，不重复计数。[学校线索]({link})')
        out.append('')
require(rendered==valid, '项目树漏院系')
md='\n'.join(out).rstrip()+'\n'
target=root/'docs/entry.md'
if '--write' in sys.argv:
    target.write_text(md,encoding='utf-8')
require(target.read_text(encoding='utf-8')==md,'run with --write')
print(len(rows),Counter(r['证据分组'] for r in rows),len({r['ID'] for r in rows}),len({(r['ID'],r['招生单位或入口']) for r in rows}),len(valid))
