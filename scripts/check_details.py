"""Join stage-four field evidence to exact undergraduate routes and render review pages."""
import csv
import io
import json
import sys
from collections import defaultdict
from datetime import date, time
from pathlib import Path
from urllib.parse import urlsplit

if __package__:
    from .unified.asia_review import evidence_status
else:
    from unified.asia_review import evidence_status


def review_label(blocks):
    if not blocks:
        return ''
    statuses = {evidence_status(block) for block in blocks}
    if 'conflict' in statuses:
        return '存在冲突'
    if 'verified' in statuses:
        return '已复核' if len(statuses) == 1 else '部分复核'
    return '部分复核' if any(b.get('fieldReview') for b in blocks) else '待复核'



root = Path(__file__).resolve().parents[1]
as_of = date(2026, 12, 21)
def read(path):
    with (root/'data'/path).open(encoding='utf-8-sig') as f:
        return list(csv.reader(f))[1:]

def check(ok, error):
    if not ok:
        raise ValueError(error)

def emit(path, data):
    target=root/path
    if '--write' in sys.argv:
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_text(data,encoding='utf-8')
    check(target.read_text(encoding='utf-8')==data,path+' 需重新生成')

schools={r[0]:r[1] for r in read('discovery/units.csv')}
routes={tuple(r[:4]):r[4:] for r in read('entry/programs.csv')}
tracks=read('entry/tracks.csv')
for route,limit in [('专硕统考',4),('专硕推免',6)]:
    ids=[x[4][:2] for x in tracks if x[:4]==['S26','金融学院','金融 025100',route]]
    check(sorted(ids)==[f'0{i}' for i in range(1,limit+1)],'央财金融方向错误 '+route)
records=json.loads((root/'data/details/evidence.json').read_text(encoding='utf-8'))
items=defaultdict(list)
unique=set()
calendar=defaultdict(list)
for rec in records:
    evidence_status(rec)
    if 'reviewOnly' in rec:
        check(isinstance(rec['reviewOnly'], bool), rec['key'])
    if rec.get('reviewOnly'):
        check('学费' not in rec['fields'] and not rec['events'], rec['key'])
    if rec['scope'] == '仅推免':
        check('推免' in rec['key'][3] and rec.get('routeType', 'recommendation_exemption') == 'recommendation_exemption', rec['key'])
    key=tuple(rec['key'])
    check(key in routes,key)
    if 'routeType' in rec:
        labels = {'recommendation_exemption': '推免', 'national_exam': '统考'}
        check(rec['routeType'] in labels and labels[rec['routeType']] in key[3], key)
    route_cycle = routes[key][0]
    dated_detail = route_cycle == '通用页' and rec['cycle'] == '2027' and '2027' in rec['scope']
    check(rec['cycle'] == '通用' or rec['cycle'] == route_cycle or dated_detail, key)
    check(date.fromisoformat(rec['checked'])<=as_of,key)
    src=urlsplit(rec['source'])
    check(src.scheme=='https' and src.hostname and rec['section'] and rec['scope'],key)
    fields=rec['fields']
    check(fields and all(fields.values()),key)
    if '学费' in fields:
        check(fields['学费'].split()[0] in ('CNY','HKD','SGD','EUR','AUD','USD') and '/' in fields['学费'],key)
    signature=(key,rec['scope'],rec['source'],rec['section'])
    check(signature not in unique,signature)
    unique.add(signature)
    items[key].append(rec)
    if key[0]=='S22':
        check(not rec['events'],'昆士兰身份区块未确认')
    for e in rec['events']:
        check(rec['cycle']=='2027' and e['zone'] and e['label'],key)
        day=date.fromisoformat(e['date'])
        if e['time']:
            time.fromisoformat(e['time'])
        if day>=as_of:
            calendar[day,e['time'],e['zone'],key[0],e['label'],rec['source']].append(key[2])
for r in read('entry/programs.csv'):
    if r[0]=='S03':
        options=[t[4][:2] for t in tracks if t[:4]==r[:4]]
        evidence=[x['scope'][:2] for x in items.get(tuple(r[:4]),[]) if '复试' in x['fields']]
        check(sorted(options)==sorted(evidence) and evidence,r[:4])
summary=['# 申请详情与核验进度','','2026-12-21 · 2027入学 · [逐校项目目录](../profiles/README.md) · [字段进度表](../../data/details/coverage.csv) · [证据原表](../../data/details/evidence.json)','',
         '每条证据仅用于列明的入学期和途径。部分采集表示已有至少一个来源片段，仍须查缺和复核。学院通知的下一轮不代表各项目均有余位。','',
         '## 后续日期（仅供核对）','','未标时区或时刻时保持未知。补件与申请截止分别显示。没有启用提醒。','',
         '| 日期 | 公示时刻及所在时区 | 学校 | 事项 | 适用项目 |','|---|---|---|---|---|']
for (day,clock,zone,k,label,link),programs in sorted(calendar.items()):
    if k=='S11':
        scope='商学院公告，核各项目余位'
    elif k=='S09':
        scope='NYU Shanghai × Stern 四项'
    else:
        scope='、'.join(dict.fromkeys(programs))
    summary.append(f'| {day} | {clock or "未标时刻"} · {zone} | [{schools[k]}]({k}.md) | [{label}]({link}) | {scope} |')
summary+=['','## 逐校进度','','| 学校 | 主表路径 | 已采集部分字段 | 尚无第四阶段记录 |','|---|---:|---:|---:|']
buffer=io.StringIO()
writer=csv.writer(buffer,lineterminator='\n')
writer.writerow(['ID','招生单位或入口','项目或专业','路径','第三阶段适用期','详情进度','已记录字段（可能仅适用于部分方向）','待查字段（未判定是否适用）','复核'])
core='学制 校区 授课语言 学费 学历 语言 材料 课程 论文 入口 时间'.split()
for k,school in schools.items():
    keys=[key for key in routes if key[0]==k]
    hit=sum(key in items for key in keys)
    title=f'[{school}]({k}.md)' if hit else f'[{school}（目录）](../profiles/{k}.md)'
    summary.append(f'| {title} | {len(keys)} | {hit} | {len(keys)-hit} |')
    page=[f'# {school} · 申请详情摘录','',f'[进度与轮次](README.md) · [方向和英文名称](../profiles/{k}.md)','',
          '未单列审核状态的摘录待人工复核。未列字段尚未核实，不能推断没有要求。下方日期为官网所列日期，历史批次不得沿用到下一届。','']
    for key in sorted(keys):
        _,unit,program,route=key
        evidence=items.get(key,[])
        fields={x for e in evidence for x in e['fields']}
        if any(e['events'] for e in evidence):
            fields.add('时间')
        writer.writerow([*key,routes[key][0],'部分采集' if evidence else '待采集','、'.join(sorted(fields)),'、'.join(x for x in core if x not in fields),review_label(evidence)])
        if not evidence:
            continue
        page+=[f'## {unit} · {program} · {route}','']
        for e in evidence:
            if e.get('reviewOnly'):
                page+=['> 仅供来源及适用范围核对，不进入正式路径、筛选或预算。','']
            if evidence_status(e) != 'pending':
                page+=[f'证据状态 {evidence_status(e)}','']
            page+=[f'### {e["scope"]} · {e["cycle"]}','']
            page.extend(f'- **{name}**　{value}' for name,value in e['fields'].items())
            if 'fieldReview' in e:
                review = e['fieldReview']
                page += ['', f'人工核验 {review["reviewedAt"]}，仅限以下结论，其余内容待核。', '']
                page.extend(f'- **{k}**　{v}' for k, v in review['confirmed'].items())
            for event in e['events']:
                day=event['date']
                past='已过' if date.fromisoformat(day)<as_of else '待复核'
                page.append(f'- **{event["label"]}**　{day} {event["time"] or "未标时刻"} · 时区{event["zone"]} · {past}')
            page+=['',f'[官网 · {e["section"]}]({e["source"]}) · 查阅 {e["checked"]}','']
    if hit:
        emit('docs/details/'+k+'.md','\n'.join(page).strip()+'\n')
emit('docs/details/README.md','\n'.join(summary)+'\n')
emit('data/details/coverage.csv',buffer.getvalue())
# Report source presence, never eligibility or human approval.
audit = io.StringIO()
audit_writer = csv.writer(audit, lineterminator='\n')
audit_writer.writerow(['ID','招生单位或入口','项目或专业','路径','骨架年度','证据块','学费原币文本','学费适用期',
                       '其他费用线索','住宿','生活费','医保','至少一项2027证据','待补字段（按字段名初筛）','复核'])
for key, route in routes.items():
    blocks = items.get(key, [])
    names = {field for block in blocks for field in block['fields']}
    tuition = [block for block in blocks if '学费' in block['fields']]
    check(len(tuition) <= 1, ('同路径多价须按方向或人群分列', key))
    hints = sorted(names & {'方向学费','学费参考','学费待核','学费上限','学院学费参考'})
    gaps = []
    for category, labels in [
        ('语言', ('语言','雅思','英语路径','截止与语言','学术雅思路径','语言与面试')),
        ('成绩及GPA', ('成绩','GPA','排名','学术条件之一')),
        ('标化', ('标化','GMAT/GRE','考试选项','雅思与标化','学位与标化')),
        ('时间线', ('时间','申请窗口','截止','年度节点','申请轮次','申请期','截止与语言','四轮申请截止')),
        ('材料', ('材料','材料与截止','登录与材料')),
        ('课程', ('课程','必修','课程（宣传册）')),
        ('结果', ('就业','去向','毕业去向','就业资料','校友统计','毕业个案')),
    ]:
        if not names.intersection(labels) and not (category == '时间线' and any(b['events'] for b in blocks)):
            gaps.append(category)
    audit_writer.writerow([*key,route[0],len(blocks),tuition[0]['fields']['学费'] if tuition else '',
                           tuition[0]['cycle'] if tuition else '', '、'.join(hints),
                           *['有记录' if field in names else '' for field in ('住宿','生活费','医保')],
                           '有' if any(b['cycle']=='2027' for b in blocks) else '',
                           '、'.join(gaps), review_label(blocks)])
emit('data/details/round2.csv',audit.getvalue())

print(len(records),'evidence blocks',len(items),'of',len(routes),'routes',len({x[0] for x in items}),'schools')
