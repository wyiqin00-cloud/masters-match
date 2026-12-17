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
    groups[k][u].append(r)
require(set(groups) <= set(schools) and len(schools)==28, '范围漂移')
require(not any('兼读' in r['路径'] or '待核' in r['路径'] for r in rows), '主表混入未核路径')
held = read('data/entry/hold.csv')
for r in held:
    k,u,p,t = (r[x] for x in ['ID','招生单位或入口','项目或专业','路径'])
    require((k,u) in valid and all(r.values()) and r['证据分组']=='隔离',r)
    require((k,u,p,t) not in seen,r)
    seen.add((k,u,p,t))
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
    writer.writerow([k,schools[k],u,count,pending,action,unit['学校来源']])
coverage=root/'data/entry/coverage.csv'
if '--write' in sys.argv:
    coverage.write_text(buffer.getvalue(),encoding='utf-8')
require(coverage.read_text(encoding='utf-8')==buffer.getvalue(),'coverage stale')
out=['# 岭院本科毕业可衔接的项目路径','',
     '2026-12-17 · [申请路径明细](../data/entry/programs.csv) · [隔离与排除记录](../data/entry/hold.csv) · [判定方法](../data/entry/README.md)','',
     '按申请入口展示。推免均需取得资格。通用页仅支持本科衔接初筛，不证明 2027 年开放。日期与个体条件另核。未列的院系尚未完成排查。','']
for k,name in schools.items():
    out += [f'## {k} {name}','']
    for u,items in groups[k].items():
        out += [f'### {u}','']
        for item in items:
            links=' '.join(f'[依据{j}]({s})' for j,s in enumerate(item['来源'].split(),1))
            out += [f"- **{item['项目或专业']}** · {item['路径']} · {item['适用期']}。{item['说明']}。{links}"]
        out.append('')
    if not groups[k]:
        out+=['暂未取得足够的项目级应届证据，见隔离表。','']
md='\n'.join(out).rstrip()+'\n'
target=root/'docs/entry.md'
if '--write' in sys.argv:
    target.write_text(md,encoding='utf-8')
require(target.read_text(encoding='utf-8')==md,'run with --write')
print(len(rows),Counter(r['证据分组'] for r in rows),len({r['ID'] for r in rows}),len({(r['ID'],r['招生单位或入口']) for r in rows}),len(valid))
