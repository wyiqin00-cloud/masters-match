#!/usr/bin/env python3
"""Convert the local European workbook and historical CSVs to a public data package."""
import argparse
import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data/europe'
UNKNOWN = '待核验：原始资料未提供可确认的值'
REFERENCE = 'https://github.com/wyiqin00-cloud/masters-match/tree/data/nor_am/data/north-america'
SCHEMA_DATE = '2026-12-18'
NORTH_SCHOOL_IDS = 'bentley-university|boston-college|boston-university|brandeis-university|brown-university|california-institute-of-technology|carnegie-mellon-university|case-western-reserve-university|columbia-university|cornell-university|dartmouth-college|duke-university|emory-university|fordham-university|georgetown-university|georgia-institute-of-technology|harvard-university|hult-international-business-school|johns-hopkins-university|lehigh-university|massachusetts-institute-of-technology|mcgill-university|new-york-university|northeastern-university|northwestern-university|princeton-university|rice-university|rutgers-university-new-brunswick|stanford-university|texas-a-and-m-university|the-ohio-state-university|tufts-university|university-of-british-columbia|university-of-california-berkeley|university-of-california-davis|university-of-california-irvine|university-of-california-los-angeles|university-of-california-san-diego|university-of-california-santa-barbara|university-of-chicago|university-of-florida|university-of-illinois-urbana-champaign|university-of-maryland-college-park|university-of-michigan-ann-arbor|university-of-north-carolina-at-chapel-hill|university-of-notre-dame|university-of-pennsylvania|university-of-rochester|university-of-southern-california|university-of-texas-at-austin|university-of-toronto|university-of-virginia|university-of-washington|university-of-wisconsin-madison|vanderbilt-university|villanova-university|wake-forest-university|washington-university-in-st-louis|yale-university'.split('|')
URL_RE = re.compile(r'https?://[^\s<>\[\]{}"“”\'，。；、！【】（）]+')
EMAIL_RE = re.compile(r'(?<![\w])[-\w.+]+@[-\w.]+\.[A-Za-z]{2,}')
PHONE_RE = re.compile(r'(?<!\d)1[3-9]\d{9}(?!\d)')
REDACT_RE = re.compile(r'(?:姓名|学号|身份证号|微信号|个人电话|个人邮箱)\s*[:：]\s*[^\s，；。\n]+')
GAP_RE = re.compile(r'待核|未核|未公开|尚未|未公布|未披露|未提供|未确认|未知|无法确认|未逐项|另核|另查')


def clean(value):
    """Keep the original fact, dropping direct personal identifiers and credentials."""
    if value is None or not str(value).strip():
        return UNKNOWN
    if isinstance(value, (int, float, bool)):
        return value
    text = str(value).strip()
    text = EMAIL_RE.sub('[邮箱已脱敏]', text)
    text = PHONE_RE.sub('[号码已脱敏]', text)
    text = REDACT_RE.sub('[个人身份已脱敏]', text)
    # Source URLs must remain public; never keep a credential-bearing query string.
    text = re.sub(r'(?i)([?&](?:api[_-]?key|access[_-]?token|secret|password|signature)=)[^&\s]+', r'\1[已脱敏]', text)
    return text


def st(value):
    return str(clean(value))


def missing(value):
    return value is None or not str(value).strip() or st(value).startswith(('待核','未核','未提供','未公开','暂无','未确认','原表无'))


def joined(*values):
    useful = list(dict.fromkeys(st(v) for v in values if v is not None and str(v).strip() and st(v) != UNKNOWN))
    return '\n'.join(useful) if useful else UNKNOWN


def first(*values):
    return next((st(v) for v in values if not missing(v)), st(next((v for v in values if v), None)))


def number(value):
    if value is None or value == '':
        return None
    try:
        n = float(value)
        return int(n) if n.is_integer() else n
    except (ValueError, TypeError):
        return None


def stable(prefix, text):
    return prefix + hashlib.sha1(text.encode('utf-8')).hexdigest()[:12]


def url_list(*values):
    output = []
    for value in values:
        if isinstance(value, (dict, list, tuple)):
            output.extend(url_list(*(value.values() if isinstance(value, dict) else value)))
            continue
        if not isinstance(value, str):
            continue
        for m in URL_RE.finditer(value):
            u = m.group().rstrip('.,;:)]')
            try:
                parsed = urlsplit(u)
            except ValueError:
                continue
            if parsed.hostname and '.' in parsed.hostname and not parsed.username and '[已脱敏]' not in u and not re.search(r'(?i)(?:^|&)(?:api[_-]?key|access[_-]?token|secret|password|signature)=',parsed.query):
                output.append(u)
    return list(dict.fromkeys(output))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write(name, obj):
    (DATA / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False)+'\n', encoding='utf-8')


def read_csv(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


def sheet(workbook, name):
    vals = list(workbook[name].values)
    headers = [str(v) for v in vals[0]]
    return [dict(zip(headers, row)) for row in vals[1:] if any(v is not None for v in row)]


def raw_fields(r):
    return {key: clean(value) for key, value in r.items()}


def legacy_fields(r):
    return {key: (clean(value) if value else None) for key, value in r.items()}


def normalize_name(s):
    return re.sub(r'[^a-z0-9\u4e00-\u9fff]', '', str(s).casefold())


def statuses(status):
    if status in ('已采集','2027规则已核','2027秋已截止','2027秋已关闭','2027新制已核','补充候选／当届费用与要求已核'):
        return '已核验'
    return '待核验'


def rank_obj(label, raw, source, programme=None):
    raw = st(raw)
    found = re.match(r'^(?:并列|=)?\s*(\d+)(?:\s*$|[（(])', raw)
    rank = int(found.group(1)) if found else None
    # A joint UZH/ETH record has different ranks and no single institutional rank.
    listed = bool(rank or 'ETH并列' in raw or '前10' in raw or '前20' in raw or 'Top' in raw)
    return {'list': label, 'listed': listed, 'rank': rank, 'displayRank': raw,
            'tied': raw.startswith(('并列','=')), 'program': programme, 'source': next(iter(url_list(source)), None)}


def evidence_type(value):
    t=st(value)
    if '合并' in t: return '官方合并专业硕士报告'
    if '项目独立报告' in t: return '项目独立报告'
    if '就业页' in t or '就业/班级页' in t: return '项目官网就业页'
    return '官网未公开'


def cultivation(r):
    name=st(r['官方英文项目名']); raw=st(r['培养类型']); src=st(r['项目官网或来源'])
    if '研究型/研究衔接（原表）' in raw or name.startswith(('MRes','Research Master')) or 'Research Master' in name:
        return '研究型硕士','研究型硕士','名称或原表明确研究型，核对具体授予与升博资格'
    if '研究型/研究衔接（官方' in raw or name.startswith('MPhil'):
        return '待核验','待核验','MPhil/研究衔接培养机制需项目明确'
    if 'taught' in src.lower() or 'postgraduate-taught' in src.lower():
        return '授课型硕士','授课型硕士','官方授课型目录路径'
    if '按原项目课程' in raw and not missing(r['硕士课程概览']):
        return '授课型硕士','授课型硕士','据已有课程描述分类（分析），官方培养类型待逐项核验'
    return '待核验','待核验','项目目录存在，培养类型未独立核实'


def career_tracks(discipline, typ):
    mapping={'金融／会计':'金融／会计','量化／数据／金融科技':'量化与商业分析','管理／商业':'咨询／管理','管理／创新':'咨询／管理','经济／政策':'经济政策与发展'}
    return list(dict.fromkeys([mapping.get(discipline,'其他商管经交叉')]+(['科研升学'] if typ=='研究型硕士' else [])))


# Explicit decisions from prior official evidence, and selected qualification checks at delivery.
SSE_FAQ='https://www.hhs.se/education/phd/faq/'
SSE_JOB='https://jobs.hhs.se/en/job/stockholm/17_fully_funded_phd_positions_in_business_administration_economics_and_finance-1001091.html'
SSE_FIN='https://www.hhs.se/education/phd/finance/finance-application/'
BATH='https://www.bath.ac.uk/courses/postgraduate-research/phd-management-integrated-full-time/'
BONN='https://www.econ.uni-bonn.de/bgse/en/apply-now'
BONN_OVERVIEW='https://www.econ.uni-bonn.de/bgse/en/doctoral-program/program-overview'
MANCHESTER='https://www.manchester.ac.uk/study/postgraduate-research/programmes/list/02976/phd-economics/'
LSE_MAN='https://www.lse.ac.uk/management/study/PhD/phd-faq'
IMPERIAL='https://www.imperial.ac.uk/business-school/study/phd/'
QUALIFICATION_UPDATES={
    'phd.eu-896cbd43b379': {'status':'exception','reason':'2027经济学招生页通常要求一年硕士层次或等效学习；优秀四年本科，或经济本科加1–2年高级数理课程可被考虑。需90 ECTS经济学课程，含至少15 ECTS论文；按等价与个案资格审核。','sources':[SSE_FAQ,SSE_JOB,'https://www.hhs.se/education/phd/economics/economics-application/'],'supervisor':'经济学博士通常第二年末确定导师。','research':'经济学课程90 ECTS含15 ECTS论文；上传最进阶英文经济学论文/文章。','tests':'GRE General必需，不能用GMAT替代，成绩5年有效；无公布最低分。','process':'在线申请，CV、证件、成绩与学历、最进阶英文论文、1500词以内研究动机和三位推荐；可能受邀面试。','deadline':'2026-12-01开放，2027-01-15 CET 23:59截止，3月通知。','references':'3位推荐人，优先研究领域学术推荐。','prereqs':'至少90 ECTS经济学课程含15 ECTS论文；本科例外需要相当于高级数学统计学习的证据。'},
    'phd.eu-747eea382b41': {'status':'explicit','reason':'SSE博士FAQ明确四年本科可申请或三年本科加一年硕士层次/等效学习；工商管理项目要求硕士层次一年或等效训练、90 ECTS工商管理含15 ECTS论文，特殊情形例外，需学校审核等价性。','sources':[SSE_FAQ,SSE_JOB,'https://www.hhs.se/education/phd/business-administration/ba-application/'],'supervisor':'按申请所列研究兴趣分配导师。','research':'工商管理课程至少90 ECTS含15 ECTS论文；需展示博士研究动机及研究匹配。','tests':'GMAT或GRE强烈建议但非硬性；无最低分。','process':'线上完整申请，按学院要求上传CV、学术记录、研究动机与相关材料，可能邀请短面试。','deadline':'2026-12-01开放，2027-01-15 CET 23:59截止，4月通知。','prereqs':'至少90 ECTS工商管理，含15 ECTS论文；特殊情形可个案考虑。'},
    'phd.eu-7530ecccd78b': {'status':'exception','reason':'2027项目招生页接受优秀四年本科申请者个案考虑；一般须有一年硕士层次或等效训练；金融/经济本科加1–2年高级数理课也可个案评估，通常需90 ECTS金融/经济含15 ECTS论文。','sources':[SSE_FIN,SSE_FAQ,SSE_JOB],'supervisor':'通常第二年末选导师；申请前联系规则仍需结合当届说明。','research':'通常须有至少15 ECTS的金融/经济学论文，上传最进阶论文/文章。','process':'线上申请，CV、证件、成绩及学位证明、英文论文、1500词以内目的陈述、三位推荐人、考试成绩；可能邀请面试。','tests':'GRE General必需，无最低分；优秀GMAT个案可考虑，成绩有效五年。'},
    'phd.eu-728b39a1d982':{'status':'exception','reason':'官方整合式博士课程页明确优秀一等本科、出色CV及强学术推荐可无硕士个案申请；MRes通过考核后在同一整合博士内升读。','sources':[BATH],'supervisor':'自拟研究方向须先找到并联系意向导师；亦可申请导师已有课题。','research':'需要显示独立科研潜力、自拟项目研究计划和方法；完成MRes全部考核及可行博士项目后进研究阶段。','process':'申请完整Integrated PhD；国际申请通常6月30日截止，需研究计划、雅思/英语证明、CV及两封推荐至少一封学术。'},
    'phd.eu-c45b4e38d8c4':{'status':'explicit','reason':'BGSE接受相关领域本科或硕士；入学即有附条件的博士升读资格，完成两年MSc Economics/Economic Research及规定进阶条件。不能等同无条件博士录取。','sources':[BONN,BONN_OVERVIEW,'https://www.econ.uni-bonn.de/bgse/en/apply-now/faq'],'tests':'BGSE的GRE必需，且用于资助考虑；普通MSc Economics的入学要求不同。','process':'按BGSE申请流程递交完整材料；通常11月15日至1月15日申请，条件式升读，不重新作为独立硕士外部申请。'},
    'phd.eu-e9b7070144ae':{'status':'explicit','reason':'2027官方明确1+1+3接受相当本校BSc或MA Economics的高水平学位，量化其他专业个案评估；1+3要求已有相当MSc训练。','sources':[MANCHESTER],'supervisor':'先明确研究题目并寻找导师，建议确认研究匹配及支持意愿；部分资助需导师提名。','research':'强数学和研究潜力，既往科研经验属于综合评审；需1500词研究计划和500词已学数理经济课程说明。','process':'在线申请；2027年9月入学截止2027-06-30，滚动审理；资助可能更早。提交研究计划、课程说明、英文证明、推荐；GRE属于评估因素。'},
}

# Additional doctoral evidence for key missing fields, collected from the paths' official pages.
DOCTORAL_DETAILS={
 'phd.eu-bc6694bcebf9':{'sources':['https://www.ucl.ac.uk/study/prospective-students/graduate/courses/management-mres-mphilphd'], 'research':'独立研究潜力及与管理研究领域匹配；课程包含研究设计及学术写作，具体申请样本要求待核。','process':'申请完整1年MRes加4年MPhil/PhD；正常截止2026-12-01，晚交窗口2027-03-01英国17:00；具体材料按当届申请入口。','fundingAmount':'官方2027/28页面：全部录取者获得学费和津贴的全额资助，具体2027/28津贴数额待核。历史2026项目页为免税GBP 26,000/年（不可当作2027金额）。','fundingDuration':'完整五年培养，全部录取者获全额资助；每阶段续资助条件按offer。','tuition':'录取学生全额学费覆盖。','deadline':'2026-12-01正常截止，2027-03-01英国17:00最终晚交窗口。'},
 'phd.eu-9f13550eafad':{'sources':['https://www.hec.edu/en/phd-program/financing','https://www.hec.edu/en/phd-program/admissions'],'fundingAmount':'HEC Foundation生活奖学金EUR 26,500/年；官网当期方案，2027/28最终offer以校方为准。','fundingDuration':'所有博士学生五年生活奖学金及全学费减免；第3年起需缴联合博士学院注册费（金额待核）。','tuition':'五年全学费减免；第3年起另缴博士学院注册费。','assistantships':'生活奖学金与RA不绑定；可选TA、RA和其他教学机会补充收入。','fundingCny':'EUR26,500/年约19.05万元人民币（2026-12-18 EUR/CNY 7.1905；https://www.chinamoney.com.cn/english/）；金额为官网当期方案。'},
 'phd.eu-e9b7070144ae':{'sources':['https://www.humanities.manchester.ac.uk/study/postgraduate-research/funding/list-of-awards/economics-phd-studentship/','https://www.manchester.ac.uk/study/postgraduate-research/programmes/list/02976/phd-economics/'],'fundingAmount':'经济学系奖学金：2026/27 UKRI年度生活费GBP 21,805，2027/28金额待公布；获奖者全学费及研究培训补助。','fundingDuration':'竞争性奖学金，1+1+3路径覆盖5年，面向各国全日制学生；并非每位录取者自动获奖。','tuition':'2027/28国际生公布GBP 23,000/年；获该奖学金可全额覆盖。','fundingCny':'2026/27生活津贴GBP21,805/年约18.69万元（2026-12-18 GBP/CNY 8.5711；https://www.chinamoney.com.cn/english/），2027/28待核。'},
 'phd.eu-728b39a1d982':{'sources':[BATH],'references':'两封推荐信，近期在读者至少一封学术。','english':'IELTS 7.0、单项6.5；TOEFL 2026-01-21前100/单项24，之后新制5.0/单项4.5；开学前24个月有效。','deadline':'国际生6月30日、本地7月31日（官网常规截止，具体当年门户确认）。'},
 'phd.eu-c45b4e38d8c4':{'sources':['https://www.econ.uni-bonn.de/bgse/en/apply-now/apply-now','https://www.econ.uni-bonn.de/bgse/en/apply-now/faq','https://www.econ.uni-bonn.de/bgse/en/doctoral-program/funding-fees'],'research':'学术目的陈述须体现研究兴趣、训练及与教师研究匹配，完成MSc研究论文；中国学历需APS，未办完可先申请但入学前必须交。','supervisor':'标准完整研究路径的初申前联系导师是否必须待核；未完成全部12门课程者，写完硕士论文且找到第一导师后才可能获得博士继续录取。','fundingAmount':'月补助现EUR1,565；自2027-10-01起EUR1,610/月。','fundingDuration':'从MSc阶段开始资助，符合学业良好状态里程碑者最长五年。','tuition':'公立项目无学费；注册及保险等费用依学校实际。','assistantships':'第二年起可有限参与额外付薪TA或RA。','references':'至少2封教授推荐，其中至少一封来自本科或硕士授课教授；可额外提交第三封。','fundingCny':'EUR1,610/月约1.16万元/月（2026-12-18 EUR/CNY 7.1905；https://www.chinamoney.com.cn/english/）。'},
 'phd.eu-8a3a7a776e4c':{'sources':['https://www.lse.ac.uk/economics/study/research/costs-and-financial-aid','https://www.lse.ac.uk/economics/study/research/phd-admissions-faqs'],'research':'2027需Research Statement替代Outline Research Proposal；不另要求独立写作样本；显示量化及研究潜力。','process':'通过LSE在线申请系统递交完整申请及Research Statement，录取时自动考虑合资格校内资金，无需独立资助申请。2027普通截止2026-12-03（已过）。','fundingAmount':'ESRC奖学金加可选授课可达GBP28,905/年；2026经济系奖学金历史为GBP28,905/年；全额/部分奖学金均有，录取不保证获资助。','fundingDuration':'合资格奖项可长达五年，授课安排和良好学业进度见各奖项规则。','deadline':'2026-12-03（2027入学，已过）。','fundingCny':'GBP28,905/年约24.77万元（2026-12-18 GBP/CNY8.5711；https://www.chinamoney.com.cn/english/），需符合相应奖项与授课条件。'},
}
# Same department and complete doctoral programme, different academic pathways.
for eid in ['phd.eu-eb891be77d84','phd.eu-132fc2ff2389','phd.eu-9a032fa5702c','phd.eu-53b51f3ba24f']:
 DOCTORAL_DETAILS[eid]={'sources':[LSE_MAN,'https://www.lse.ac.uk/management/study/PhD/phd-statement-of-purpose','https://www.lse.ac.uk/management/study/PhD/costs-and-financial-aid'],'research':'申请需学术目的陈述及研究计划概要，说明拟研究兴趣、研究潜力和与学院方向的契合。','supervisor':'普通管理系MRes/PhD申请无需预先联系潜在导师（访问研究生例外）；应说明研究兴趣与师资匹配。','process':'LSE在线申请系统，研究计划概要、学术目的陈述、相关学术记录、推荐及项目要求的GRE或GMAT，具体截止见各方向官方页面。','fundingDuration':'竞争性部门及ESRC等资助，部门跨五个方向约7项/年，年度续期需满足进度；各方向金额、期限需按具体offer。'}
for eid in ['phd.eu-767de1164e82','phd.eu-c7fc1d11f288','phd.eu-4ab252f2ed4b']:
 DOCTORAL_DETAILS[eid]={'sources':[IMPERIAL],'supervisor':'申请前无需先获得导师同意，但应在申请列出潜在导师并在目的陈述说明研究匹配。','process':'线上申请；招生团队核完整材料后进入学术选拔委员会，入围者参加教员小组面试；海外可电话或Zoom；结果以邮件及My Imperial门户发布。2027普通批次已关闭。','research':'强学术成绩、明确科研潜力、分析能力；通常硕士训练和论文，极优秀本科可个案例外。','deadline':'2027入学普通申请已关闭，后续个案需核门户。'}
for eid in ['phd.eu-896cbd43b379','phd.eu-747eea382b41','phd.eu-7530ecccd78b']:
 DOCTORAL_DETAILS[eid]={'sources':[SSE_FAQ,SSE_JOB],'fundingAmount':'2027招聘及项目页列明入学时SEK26,000/月，后续学年标准可能变化。','fundingDuration':'2027公开岗位为全额资助；项目培养一般五年（个别方向/个人进度不同），具体续资助及年限依录取合同。'}


def qualification(r):
    key=r['博士项目ID']; status=st(r['资格状态']); text=st(r['本科直申资格／硕士要求'])
    sources=url_list(r['来源URL'],r['附加官方来源'])
    if key in QUALIFICATION_UPDATES:
        return QUALIFICATION_UPDATES[key]
    if status.startswith('本科可申请'):
        return {'status':'explicit','reason':text,'sources':sources}
    if status.startswith('本科例外'):
        return {'status':'exception','reason':text,'sources':sources}
    if key=='phd.eu-f88317cd52f5':
        return {'status':'excluded_unverified','reason':'EPFL一般博士FAQ允许四/五年本科例外申请，但EDFI使用SFI特别招生流程；SFI要求金融或经济硕士或由委员会认定等效，尚无EDFI明确本科直申证据。','sources':sources+['https://www.epfl.ch/education/admission/admission-2/phd-admission-criteria-and-application/applications-faqs/','https://www.sfi.ch/en/phd/faq','https://www.sfi.ch/de/phd/jetzt-bewerben']}
    if '需硕士' in status or '硕士' in status and '历史' in status:
        return {'status':'excluded_masters_required','reason':joined(text,status),'sources':sources}
    return {'status':'excluded_unverified','reason':joined(text,status),'sources':sources}


class Registry:
    def __init__(self):
        self.entries={}
    def attach(self, entity_type, entity_id, field, values):
        ids=[]
        for url in url_list(values):
            sid=stable('src.',url)
            item=self.entries.setdefault(sid,{'id':sid,'url':url,'host':urlsplit(url).hostname,'references':{}})
            if item['url']!=url: raise ValueError('Source hash collision')
            item['references'].setdefault((entity_type,entity_id),set()).add(field)
            ids.append(sid)
        return ids
    def finish(self):
        return [dict(item,references=[{'entityType':t,'entityId':i,'fields':sorted(fields)} for (t,i),fields in sorted(item['references'].items())]) for _,item in sorted(self.entries.items())]


def source_fields(registry, entity_type, eid, row, prefix='europe.sourceFields'):
    for field,value in row.items():
        registry.attach(entity_type,eid,f'{prefix}.{field}',value)


def build_master(row, legacy, registry):
    r=row; eid=r['项目ID']; name=st(r['官方英文项目名']); typ,cult,typ_note=cultivation(r); status=statuses(r['资料状态']);
    availability='closed' if any(s in st(r['资料状态']) for s in ('已截止','已关闭')) else ('unknown' if '待核' in st(r['资料状态']) else 'verify_current_portal')
    source_fields(registry,'master',eid,r)
    if legacy: source_fields(registry,'master',eid,legacy,'europe.legacyProgram')
    adm_fields=[r['项目官网或来源'],r['申请流程政策来源'],r['本科与先修'],r['语言要求'],r['标化、考试与面试'],r['奖学金详情来源']]
    if legacy: adm_fields.extend([legacy.get(k) for k in ('program_source_url','english_requirement_source_url','admissions_status_source_url','application_fee_source_url')])
    adm_urls=url_list(adm_fields); out_urls=url_list(r['就业资料来源'],r['第二轮就业官方来源'],r['公开就业结果及口径'],r['第二轮就业结果与统计口径']);
    adm_ids=registry.attach('master',eid,'admissions.sources',adm_urls); out_ids=registry.attach('master',eid,'outcomes.sources',out_urls)
    primary=url_list(r['项目官网或来源'],legacy or {})
    fees={'tuitionOriginal':st(r['项目学费原币与口径']),'currency':st(r['原始币种']),'tuitionCnyEstimate':None if number(r['学费（万元）']) is None else round(number(r['学费（万元）'])*10000,2),'totalBudgetCnyEstimate':None if number(r['总预算估算（万元）']) is None else round(number(r['总预算估算（万元）'])*10000,2),'totalBudgetLowCny':None if number(r['全支出低估（万元）']) is None else round(number(r['全支出低估（万元）'])*10000,2),'totalBudgetHighCny':None if number(r['全支出高估（万元）']) is None else round(number(r['全支出高估（万元）'])*10000,2),'exchangeRateAndDate':st(r['汇率日期与来源']),'budgetBasis':st(r['全支出估算口径与来源']),'scholarships':joined(r['奖学金'],r['奖学金类型与金额'],r['奖学金申请方式／条件与时间']),'scholarshipSources':url_list(r['奖学金详情来源'])}
    # Fee observations and budget assumptions are independently dated and sourced.
    def fee_line(text, label):
        match=re.search(r'^'+re.escape(label)+r'：(.+)$',st(text),re.M)
        return match.group(1).strip() if match else UNKNOWN
    fees.update({'tuitionYear':fee_line(fees['tuitionOriginal'],'费用年份'),
                 'tuitionStatus':fee_line(fees['tuitionOriginal'],'费用状态'),
                 'tuitionSources':url_list(fees['tuitionOriginal']),
                 'budgetStatus':fee_line(fees['budgetBasis'],'预算状态'),
                 'budgetSources':url_list(fees['budgetBasis']),
                 'exchangeRateSources':url_list(fees['exchangeRateAndDate'])})
    for field in ('tuitionSources','budgetSources','exchangeRateSources'):
        fees[field+'Ids']=registry.attach('master',eid,'europe.costs.'+field,fees[field])
    application_fee_text=st(r['申请费（当地币种）'])
    fees.update({'applicationFeeYear':fee_line(application_fee_text,'申请费年份'),
                 'applicationFeeStatus':fee_line(application_fee_text,'申请费状态'),
                 'applicationFeeSources':url_list(application_fee_text),
                 'livingCostStatus':fee_line(fees['budgetBasis'],'生活费用状态'),
                 'housingOriginal':fee_line(fees['budgetBasis'],'住宿参考'),
                 'housingSources':url_list(fee_line(fees['budgetBasis'],'住宿来源'))})
    for field in ('applicationFeeSources','housingSources'):
        fees[field+'Ids']=registry.attach('master',eid,'europe.costs.'+field,fees[field])
    breakdown_text=fee_line(fees['budgetBasis'],'预算分项（人民币元）')
    def budget_component(label):
        match=re.search(re.escape(label)+r'=(null|[0-9.]+)',breakdown_text)
        return float(match.group(1)) if match and match.group(1)!='null' else None
    fees['budgetBreakdownCny']={name:budget_component(label) for name,label in (
        ('tuition','学费'),('applicationFee','申请费'),('otherSchoolFees','其他校方费用'),
        ('livingLow','生活低'),('livingHigh','生活高'),('visaTravelAndSettlementReserve','安置签证预留'),('tuitionIncreaseReserve','涨价预留'))}
    fees['applicationFeeCnyEstimate']=fees['budgetBreakdownCny']['applicationFee']
    fee_match=re.match(r'^(GBP|EUR|CHF|DKK|NOK|SEK|PLN)\s+([0-9,.]+)',application_fee_text)
    fees['applicationFeeCurrency']=fee_match.group(1) if fee_match else None
    fees['applicationFeeAmountOriginal']=float(fee_match.group(2).replace(',','')) if fee_match else None
    # Source URL is separately indexed, no modification of historical application-rule evidence.
    registry.attach('master',eid,'europe.applicationProcess.applicationFeeOriginal', fees['applicationFeeSources'])
    procedure={'applicationFlow':st(r['2027/28申请入口与流程']),'roundsAndOpenDates':st(r['开放日期与申请轮次']),'materials':st(r['申请材料清单']),'essays':st(r['文书任务与字数']),'references':st(r['推荐信要求']),'applicationFeeOriginal':st(r['申请费（当地币种）']),'testsAndInterview':st(r['标化、考试与面试']),'offerRelease':st(r['放榜时间／通知渠道']),'depositAndDeadline':st(r['留位费／缴费期限']),'acceptanceAndEnrollment':st(r['接受录取及入学前手续']),'specialRules':st(r['特殊规则']),'choiceRestrictions':st(r['志愿组合限制／招聘准备']),'sources':url_list(r['申请流程政策来源'],r['项目官网或来源'])}
    return {'id':eid,'kind':'master','schoolId':r['院校ID'],'name':name,
      'identity':{'college':st(r['学院／院系']),'degreeLevel':'master','degreeType':typ,'cultivationType':cult,'discipline':st(r['专业领域']),'careerTracks':career_tracks(st(r['专业领域']),typ)},
      'delivery':{'campus':st(r['校区／城市']),'format':st(r['授课形式']),'duration':str(r['学制（月）'])+'个月' if number(r['学制（月）']) is not None else UNKNOWN,'intake':joined(r['开学季（核实口径）'],r['申请截止／到校'],r['目标入学季']),'stem':'不适用：美国STEM/OPT口径；见欧洲工作政策','tuitionAndCosts2027':joined(fees['tuitionOriginal'],f"人民币学费估算 {fees['tuitionCnyEstimate']} 元" if fees['tuitionCnyEstimate'] is not None else '人民币学费待核',f"人民币全程总预算 {fees['totalBudgetLowCny']}–{fees['totalBudgetHighCny']} 元（估算）" if fees['totalBudgetLowCny'] is not None and fees['totalBudgetHighCny'] is not None else '人民币总预算待核',fees['budgetBasis']),'legacySummary':joined(r['特殊规则'],r['志愿组合限制／招聘准备'])},
      'curriculum':{'courseworkAndQuantIntensity':joined(r['硕士课程概览'],'数学强度（分析）：'+st(r['数学强度（分析）']),'编程强度（分析）：'+st(r['编程强度（分析）'])),'practicumAndCapstone':joined(r['实践／毕业论文／Capstone'],r['活动与职业发展']),'classProfile':st(r['班级画像／规模'])},
      'admissions':{'gpa':{'hardRequirement':st(r['官方最低GPA／原始口径']),'competitiveReference':st(r['竞争性GPA／参考类型'])},'researchAndThesis':st(r['科研／论文要求（明确规则）']),'internshipAndWorkExperience':st(r['实习／工作经验（明确规则）']),'recommendations':st(r['推荐信要求']),'prerequisites':st(r['本科与先修']),'lingnanFitAndPreparation':st(r['岭南适配与补课（分析）']),'undergraduateMajorRestriction':st(r['本科专业限制']),'standardizedTests':st(r['GRE／GMAT']),'englishProficiency':st(r['语言要求']),'internationalStudentEligibility':st(r['国际生资格']),'applicationRoundsAndDeadlines2027':joined(r['申请截止／到校'],r['开放日期与申请轮次']),'otherMaterials':joined(r['申请材料清单'],r['文书任务与字数'],r['标化、考试与面试'],r['申请费（当地币种）']),'sources':adm_urls,'sourceIds':adm_ids,'evidenceExcerpt':'中文转述及原始字段见申请细则和来源；'+st(r['核验范围与具体缺口'])},
      'outcomes':{'reportCohort':st(r['就业报告届别']),'evidenceType':evidence_type(r['就业证据类型']),'industries':st(r['就业行业']),'roles':st(r['典型岗位']),'employers':st(r['主要雇主']),'regions':st(r['就业地区']),'employmentResults':first(r['第二轮就业结果与统计口径'],r['公开就业结果及口径']),'salaryAndBasis':st(r['薪酬与统计口径']),'internationalStudentEvidence':st(r['国际学生就业证据']),'summary':joined(r['职业方向（培养匹配）'],r['公开就业结果及口径']),'sources':out_urls,'sourceIds':out_ids},
      'recommendation':{'infoStatus':status,'level':'有条件关注' if status=='已核验' and availability!='closed' else '待核验','riskNotes':joined(r['核验范围与具体缺口'],r['资料状态'],r['特殊规则'])},
      'provenance':{'sourceUrl':primary[0] if primary else UNKNOWN,'sourceDescription':'欧洲Excel；当届及历史证据按原字段，来源细分见登记表','pageVerifiedAt':st(r['核验日期']),'fieldsVerifiedAt':st(r['核验日期']),'lineageId':eid,'recordOrigin':'original' if legacy or '原始记录' in st(r['更新记录']) else 'new','changeNote':st(r['更新记录']),'schoolSourceRecordId':r['院校ID'],'sourceRecordId':eid},
      'europe':{'nameAsPublished':st(r['项目']),'awardTypeOriginal':st(r['学位类型']),'cultivationBasis':typ_note,'intakeYear':st(r['目标入学季']),'sourceYear':st(r['官方网站信息年份']),'intakeAvailability':availability,'durationMonths':number(r['学制（月）']),'costs':fees,'applicationProcess':procedure,'workVisa':{'policy':st(r['毕业后工作政策（国家级）']),'sources':url_list(r['工作政策官方来源'])},'lingnan':{'relationshipSummary':st(r['岭院关联与申请案例']),'caseSummary':joined(r['公开录取案例详表'],r['第二轮新增公开录取案例（来源及证据等级）']),'evidenceStatus':st(r['案例证据等级与缺口']),'caseIds':[],'fitAnalysis':st(r['申请背景侧重点']),'analysisBasis':st(r['侧重点依据'])},'legacyProgramId':legacy['program_id'] if legacy else None,'legacyProgram':legacy_fields(legacy) if legacy else None,'ruleIds':[],'sourceFields':raw_fields(r)}}


def build_doctoral(row,q,registry):
    r=row; eid=r['博士项目ID']; extra=DOCTORAL_DETAILS.get(eid,{}); src=list(dict.fromkeys(url_list(r['来源URL'],r['附加官方来源'],q['sources'],extra.get('sources',[])))); source_fields(registry,'doctoral',eid,r); ids=registry.attach('doctoral',eid,'provenance.sources',src);registry.attach('doctoral',eid,'europe.qualificationEvidence.sources',q['sources'])
    registry.attach('doctoral',eid,'europe.additionalVerificationSources',extra.get('sources',[]));registry.attach('doctoral',eid,'europe.fundingCnyReference',extra.get('fundingCny',''))
    registry.attach('doctoral',eid,'admission.directBachelorEligibility',q['sources'])
    field_paths={'research':'admission.researchAndWriting','supervisor':'admission.supervisorContactPolicy','process':'europe.applicationFlow','tests':'admission.standardizedTests','deadline':'admission.deadline2027','prereqs':'admission.prerequisites','references':'admission.academicRecommendations','english':'admission.englishProficiency','fundingAmount':'europe.fundingOriginal','fundingDuration':'funding.guaranteeAndDuration','tuition':'europe.tuitionOriginal','assistantships':'europe.assistantships','fundingCny':'europe.fundingCnyReference'}
    for values in (q,extra):
        for key,path in field_paths.items():
            if values.get(key): registry.attach('doctoral',eid,path,values.get('sources',[]))
    research=first(extra.get('research'),q.get('research'),joined(r['科研要求'],r['研究计划'],r['Writing Sample'])); supervisor=first(extra.get('supervisor'),q.get('supervisor'),r['导师联系规则']); process=first(extra.get('process'),q.get('process'),r['申请流程及材料']); tests=first(q.get('tests'),r['GRE／GMAT']);
    funding_amount=first(extra.get('fundingAmount'),r['资助金额（原币）']); funding_duration=first(extra.get('fundingDuration'),r['资助期限／保证']); tuition=first(extra.get('tuition'),r['学费（原币）']);
    status='待核验' if any(missing(v) or GAP_RE.search(v) for v in (research,supervisor,process,funding_amount,funding_duration)) else '已核验'
    return {'id':eid,'kind':'doctoral','schoolId':r['院校ID'],'name':st(r['项目名称']),'cultivationType':'本科直博（PhD）','college':st(r['院系／学院']),'discipline':st(r['研究方向']),'researchAreas':st(r['研究方向']),
      'admission':{'directBachelorEligibility':q['reason'],'gpaRequirement':st(r['绩点及原始口径']),'researchAndWriting':research,'prerequisites':first(q.get('prereqs'),r['先修课及数学']),'academicRecommendations':first(extra.get('references'),q.get('references'),r['学术推荐信']),'standardizedTests':tests,'englishProficiency':first(extra.get('english'),r['英语／其他语言']),'supervisorContactPolicy':supervisor,'deadline2027':first(extra.get('deadline'),q.get('deadline'),r['申请日期／轮次']),'lingnanResearchFit':st(r['岭南适配及补课（分析）'])},
      'funding':{'guaranteeAndDuration':funding_duration,'tuitionWaiverAndStipend':joined(tuition,funding_amount)},'outcomes':{'academicPlacement':st(r['学术／就业去向'])},
      'provenance':{'sources':src,'sourceIds':ids,'sourceUrl':src[0] if src else UNKNOWN,'evidenceExcerpt':q['reason'],'infoStatus':status,'riskNotes':joined(r['具体缺口'],'资格已核验；每项其他要求以官方项目为准'),'fieldsVerifiedAt':st(r['核验日期']),'lineageId':eid,'sourceRecordId':eid,**({'primarySourceId':ids[0]} if ids else {})},
      'europe':{'qualificationEvidence':{'classification':q['status'],'officialEvidence':q['reason'],'sources':q['sources'],'verifiedAt':SCHEMA_DATE},'routeType':st(r['培养类型']),'intakeYear':st(r['目标入学季']),'duration':st(r['学制']),'startDate':st(r['入学时间']),'researchProposal':st(r['研究计划']),'writingSample':st(r['Writing Sample']),'interview':st(r['面试']),'applicationFlow':process,'progressionConditions':st(r['继续攻读条件']),'fundingOriginal':funding_amount,'tuitionOriginal':tuition,'fundingDuration':funding_duration,'fundingCnyReference':first(extra.get('fundingCny'),r['资助人民币参考及汇率来源']),'assistantships':first(extra.get('assistantships'),r['RA／TA']),'additionalVerificationSources':extra.get('sources',[]),'sourceFields':raw_fields(r)}}


def archive(row,q,registry):
    eid='archived.'+row['博士项目ID'].removeprefix('phd.'); src=url_list(row['来源URL'],row['附加官方来源'],q['sources']); source_fields(registry,'archived',eid,row);ids=registry.attach('archived',eid,'evidenceUrls',src)
    category='必须先取得硕士或先独立衔接' if q['status']=='excluded_masters_required' else '本科直申资格未核验'
    return {'id':eid,'kind':'archived','schoolId':row['院校ID'],'schoolName':st(row['学校']),'programName':st(row['项目名称']),'originalDegreeLevel':'doctoral','category':category,'reason':q['reason'],'replacement':None,'evidenceUrls':src,'sourceUrl':src[0] if src else None,'originalRecordId':row['博士项目ID'],'verifiedAt':st(row['核验日期']),'sourceGroup':'欧洲博士原始路径','sourceRecordId':row['博士项目ID'],'europe':{'qualificationClassification':q['status'],'sourceIds':ids,'sourceFields':raw_fields(row)}}


def build_school(row,i,masters,doctoral,registry):
    r=row; eid=r['院校ID'];source_fields(registry,'school',eid,r);mp=[p for p in masters if p['schoolId']==eid];dp=[p for p in doctoral if p['schoolId']==eid];rc=Counter(p['identity']['degreeType'] for p in mp)
    rank={'qs2027World':rank_obj('QS World University Rankings 2027',r['QS 2027世界排名'],r['QS官方来源']),'usNews2027National':rank_obj('U.S. News Best National Universities 2027','不适用：欧洲地区',None),'ft2026MiM':rank_obj('Financial Times Masters in Management 2026',r['FT 2026 MiM'],r['FT MiM来源及证据类型']),'ft2026MiFPreExperience':rank_obj('Financial Times Masters in Finance Pre-experience 2026',r['FT 2026 MiF pre-experience'],r['FT MiF来源及证据类型'])}
    for k,v in rank.items():registry.attach('school',eid,'rankings.'+k+'.source',v['source'])
    basis=[x for x in re.split(r'[；\n]+',st(r['院校入选依据'])) if x]
    return {'id':eid,'name':st(r['标准英文名']),'sequence':i,'country':st(r['国家／地区']),'businessSchoolOrDepartments':st(r['院系／学院（已记录）']),'rankings':rank,'qualification':{'basis':basis,'status':'符合' if st(r['资格核验状态'])=='已有来源' else '待核验','verifiedAt':st(r['核验日期']),'notes':joined(r['资格核验状态'],r['缺口／范围说明'])},'counts':{'programsTotal':len(mp)+len(dp),'masterTaughtIncludingOptionalResearch':rc['授课型硕士']+rc['授课型硕士／可选研究方向'],'masterResearch':rc['研究型硕士'],'directPhD':len(dp),'masterUnclassified':rc['待核验']},'sourceRecordId':eid,'sourceTable':'院校总表','europe':{'chineseName':st(r['学校中文名']),'rankingVerificationStatus':{k:('不适用' if k=='usNews2027National' else ('已取得名次或区间线索' if v['listed'] else '待核验：无法判断是否上榜')) for k,v in rank.items()},'lingnanEvidence':st(r['岭院合作／校友证据']),'lingnanSources':url_list(r['岭院来源']),'workVisa':{'policy':st(r['毕业后工作政策']),'sources':url_list(r['工作政策官方来源'])},'sourceFields':raw_fields(r)}}


def official_source(url):
    # The historical rules table contains institutional and official public-policy pages.
    host=urlsplit(url).hostname or ''
    return not any(x in host for x in ('compassedu','reddit','chasedream','quantnet','gmatclub','sohu','study-in-europe','beehive','xdf','jjl','igo.cn'))


def compare_rule(rule,row):
    """Compare like-for-like explicit numeric fields; dates remain snapshots rather than live status."""
    field=rule['student_field']; v=number(rule['threshold_number']); cat=rule['category']
    if v is not None and field.startswith('application_fee_'):
        currency=field.removeprefix('application_fee_').upper(); txt=st(row['申请费（当地币种）']); symbols={'GBP':'[£]','EUR':'[€]','CHF':'CHF','DKK':'DKK','NOK':'NOK','SEK':'SEK'}
        pattern=rf'(?:{symbols.get(currency,currency)}|{currency})\s*([\d,]+(?:\.\d+)?)'
        matches=[float(n.replace(',','')) for n in re.findall(pattern,txt,re.I)]
        if len(set(matches))==1:
            return ('consistent' if matches[0]==v else 'conflict', '最新表申请费：'+txt)
    if v is not None and field=='ielts_academic_overall':
        txt=st(row['语言要求']); m=re.search(r'IELTS.{0,35}?(?:总分|overall)\s*[：:≥>= ]*([4-9](?:\.\d+)?)',txt,re.I)
        if m and not ('历史' in txt or '待核' in txt[:m.start()]):
            return ('consistent' if float(m.group(1))==v else 'conflict','最新表语言：'+txt)
    if v is not None and field in ('ielts_academic_reading','ielts_academic_listening','ielts_academic_writing','ielts_academic_speaking'):
        txt=st(row['语言要求']);m=re.search(r'(?:四项各|各项至少|各项≥|单项至少|单项≥|各单项均≥|单项不低于|各项不低于)\s*([4-9](?:\.\d+)?)',txt)
        if m:return ('consistent' if float(m.group(1))==v else 'conflict','最新表语言：'+txt)
    if rule['rule_id'].endswith('tuition_cost') and v is not None:
        raw=st(row['项目学费原币与口径']);currency=st(row['原始币种']);unit=rule['threshold_unit']
        total=re.search(r'(?:两年(?:全额|学费)?|总学费|全程学费)\s*[：:]?\s*([\d,]+(?:\.\d+)?)',raw)
        if total and currency.upper()==unit.upper():
            return ('consistent' if abs(float(total.group(1).replace(',',''))-v)<1 else 'conflict','按全程口径对比（年度费用另存）：'+raw)
        m=re.search(r'\b(?:GBP|EUR|CHF|NOK|DKK|SEK)\s*([\d,]+(?:\.\d+)?)',raw)
        if m and currency.upper()==unit.upper() and not any(x in raw for x in ('每学期','每年','历史','待核','M2')):
            return ('consistent' if abs(float(m.group(1).replace(',',''))-v)<1 else 'conflict','最新表学费：'+raw)
    if cat in ('时间','住宿','奖学金','资助专项','费用','志愿'):
        return 'snapshot_review','时效或适用路径须按最新表与官方门户复核；旧规则完整保存'
    return 'retained','未发现可精确直接比较的冲突；沿用带原适用条件的来源规则，仍需在申请时核验'


def convert_rule(r,program_map,rows_by_id,registry):
    eid=stable('rule.eu-',r['rule_id']);pid=program_map[r['program_id']];related=program_map[r['related_program_id']] if r['related_program_id'] else None
    source=url_list(r['source_url'],r['secondary_source_url']);ids=registry.attach('applicationRule',eid,'sources',source);source_fields(registry,'applicationRule',eid,r,'legacyFields');registry.attach('master',pid,'application_rules',source)
    compare,note=compare_rule(r,rows_by_id[pid]); registry.attach('applicationRule',eid,'reconciliation.note',url_list(note)); level=r['requirement_level']; official=bool(source and official_source(source[0])); evidence='官方硬性要求' if official and level=='必需' else ('官方建议' if official and level=='建议' else '待核验')
    state='待人工核验' if level=='待核实' or compare in ('conflict','snapshot_review') or not official else '保留适用规则'
    isgate=(state=='保留适用规则' and level=='必需' and r['stage'] in ('申请','初筛') and r['category'] in ('学历','先修','语言','标化','材料') and r['comparison'] not in ('','MANUAL_REVIEW','PROVISIONAL'))
    return {'id':eid,'kind':'applicationRule','programId':pid,'relatedProgramId':related,'legacyRuleId':r['rule_id'],'legacyProgramId':r['program_id'],'intakeYear':st(r['intake_year']),'category':st(r['category']),'requirementLevel':level,'evidenceClass':evidence,'stage':st(r['stage']),'systemAction':st(r['system_action']),'applicability':st(r['applicability']),'applicabilityKey':r['applicability_key'] or None,'alternativeGroup':r['alternative_group'] or None,'alternativeOption':r['alternative_option'] or None,'title':st(r['rule_title']),'detail':st(r['rule_detail']),'studentField':r['student_field'] or None,'comparison':r['comparison'] or None,'thresholdNumber':number(r['threshold_number']),'thresholdUnit':r['threshold_unit'] or None,'thresholdText':r['threshold_text'] or None,'eventDatetime':r['event_datetime'] or None,'sourceTitle':st(r['source_title']),'sourceSection':st(r['source_section']),'sources':source,'sourceIds':ids,'checkedOn':st(r['checked_on']),'reconciliation':{'status':compare,'note':note,'evaluationStatus':state,'isAdmissionGate':isgate,'provisional':True},'legacyFields':legacy_fields(r)}


def csv_case(r,program_map,by_program,key_map,registry):
    eid=stable('case.eu-',r['evidence_id']);direct=program_map.get(r['program_id']);candidate=program_map.get(r['candidate_program_id']);school=by_program.get(direct or candidate,{}).get('schoolId') or key_map.get(r['institution_key'])
    assert school, r['evidence_id']
    if r['evidence_scope']!='具体项目':candidate=direct or candidate;direct=None
    source=url_list(r['source_url'],r['secondary_source_url']);ids=registry.attach('case',eid,'sources',source);source_fields(registry,'case',eid,r,'legacyFields')
    registry.attach('school',school,'cases_and_partnerships',source)
    if direct or candidate: registry.attach('master',direct or candidate,'cases_and_partnerships',source)
    isthird='第三方' in r['evidence_type'] or any(not official_source(u) for u in source)
    cls='第三方录取案例' if isthird else ('官方合作事实' if '合作' in r['evidence_type'] else '公开升学证据')
    return {'id':eid,'kind':'case','schoolId':school,'programId':direct,'candidateProgramId':candidate,'legacyEvidenceId':r['evidence_id'],'evidenceType':st(r['evidence_type']),'evidenceScope':st(r['evidence_scope']),'evidenceClass':cls,'verificationStatus':st(r['verification_status']),'relationshipType':st(r['relationship_type']),'resultStatus':st(r['result_status']),'summary':joined(r['evidence_summary'],r['reported_result']),'undergraduateBackground':joined(r['undergraduate_institution'],r['undergraduate_major'],r['origin_background']),'academicScore':st(r['academic_score_as_reported']),'languages':st(r['language_scores']),'standardizedTests':st(r['standardized_tests']),'experience':joined(r['internships'],r['research_projects'],r['competitions'],r['other_details']),'sources':source,'sourceIds':ids,'sourcePublishedDate':r['source_published_date'] or None,'verifiedAt':st(r['checked_on']),'targetIntakeYear':st(r['target_intake_year']),'derivedFrom':'legacy_csv','legacyFields':legacy_fields(r)}


def workbook_evidence(row,entity,field,registry):
    txt=row.get(field); urls=url_list(txt)
    if not urls or not txt or st(txt).startswith('待核'):return None
    is_school=entity['kind']=='school'; sid=entity['id'] if is_school else entity['schoolId']; pid=None if is_school else entity['id']; eid=stable('case.eu-',entity['id']+'|'+field)
    sourceids=registry.attach('case',eid,'sources',urls);registry.attach(entity['kind'],entity['id'],'cases_and_partnerships',urls)
    evidence='院校/项目线索（原文见来源）' if '关联' in field or is_school else '项目病例摘要（第三方或公开资料）'
    return {'id':eid,'kind':'case','schoolId':sid,'programId':None,'candidateProgramId':pid,'legacyEvidenceId':None,'evidenceType':'Excel来源摘要','evidenceScope':'院校' if is_school or '关联' in field else '项目相关案例摘要','evidenceClass':evidence,'verificationStatus':'保留原字段核验口径；非统一确认的项目录取案例','relationshipType':field,'resultStatus':'按原字段各来源及年份核验','summary':st(txt),'undergraduateBackground':UNKNOWN,'academicScore':UNKNOWN,'languages':UNKNOWN,'standardizedTests':UNKNOWN,'experience':UNKNOWN,'sources':urls,'sourceIds':sourceids,'sourcePublishedDate':None,'verifiedAt':st(row['核验日期']),'targetIntakeYear':st(row.get('目标入学季','2027/28')),'derivedFrom':'workbook_summary','legacyFields':None}


def missing_report(records,sections):
    result=[]; by_field=Counter()
    for record in records:
        gaps=[]
        for s in sections:
            for key,value in record[s].items():
                if isinstance(value,dict):
                    for k,v in value.items():
                        if isinstance(v,str) and GAP_RE.search(v): gaps.append(f'{s}.{key}.{k}')
                elif isinstance(value,str) and GAP_RE.search(value):gaps.append(f'{s}.{key}')
        for field in gaps:by_field[field]+=1
        if gaps:result.append({'entityId':record['id'],'name':record['name'],'uncertainFields':sorted(set(gaps))})
    return result,dict(by_field.most_common())


def make_schema():
    """Common definitions follow North America 1.0.0; extensions are local and typed."""
    ref=lambda name:{'$ref':'#/$defs/'+name}
    string=ref('nonEmptyString'); nullable=ref('nullableString'); urls=ref('urlArray'); sourceids=ref('sourceIdArray')
    def obj(properties, required=None, additional=False):
        return {'type':'object','required':list(properties) if required is None else required,'properties':properties,'additionalProperties':additional}
    def strings(keys):return {k:string for k in keys.split()}
    def enum(*items):return {'enum':list(items)}
    def array(items,minimum=0):return {'type':'array','items':items,'minItems':minimum,'uniqueItems':True}
    num={'type':['number','null']}; integer={'type':'integer','minimum':0}; boolean={'type':'boolean'}
    defs={'nonEmptyString':{'type':'string','minLength':1},'nullableString':{'type':['string','null']},'url':{'type':'string','pattern':'^https?://'},'urlArray':array(ref('url')),'sourceIdArray':array({'type':'string','pattern':'^src\\.[a-f0-9]{12}$'}),
          'rawFields':{'type':'object','minProperties':1,'additionalProperties':{'type':['string','number','boolean','null']}},'objectFile':{'type':'object','minProperties':1}}
    defs['ranking']=obj({'list':string,'listed':boolean,'rank':{'type':['integer','null'],'minimum':1},'displayRank':nullable,'tied':boolean,'program':nullable,'source':nullable})
    counts=obj({k:integer for k in ('programsTotal','masterTaughtIncludingOptionalResearch','masterResearch','directPhD','masterUnclassified')})
    visa=obj({'policy':string,'sources':urls})
    defs['school']=obj({'id':string,'name':string,'sequence':{'type':'integer','minimum':1},'country':string,'businessSchoolOrDepartments':string,'rankings':obj({k:ref('ranking') for k in ('qs2027World','usNews2027National','ft2026MiM','ft2026MiFPreExperience')}),'qualification':obj({'basis':array(string,1),'status':enum('符合','不符合','待核验'),'verifiedAt':string,'notes':string}),'counts':counts,'sourceRecordId':string,'sourceTable':string,'europe':obj({'chineseName':string,'rankingVerificationStatus':obj({k:string for k in ('qs2027World','usNews2027National','ft2026MiM','ft2026MiFPreExperience')}),'lingnanEvidence':string,'lingnanSources':urls,'workVisa':visa,'sourceFields':ref('rawFields')})})
    cost=obj({**strings('tuitionOriginal currency exchangeRateAndDate budgetBasis scholarships tuitionYear tuitionStatus budgetStatus applicationFeeYear applicationFeeStatus livingCostStatus housingOriginal'),**{k:urls for k in ('tuitionSources','budgetSources','exchangeRateSources','applicationFeeSources','housingSources')},**{k:sourceids for k in ('tuitionSourcesIds','budgetSourcesIds','exchangeRateSourcesIds','applicationFeeSourcesIds','housingSourcesIds')},'applicationFeeCnyEstimate':num,'applicationFeeCurrency':nullable,'applicationFeeAmountOriginal':num,'budgetBreakdownCny':obj({k:num for k in ('tuition','applicationFee','otherSchoolFees','livingLow','livingHigh','visaTravelAndSettlementReserve','tuitionIncreaseReserve')}),'tuitionCnyEstimate':num,'totalBudgetCnyEstimate':num,'totalBudgetLowCny':num,'totalBudgetHighCny':num,'scholarshipSources':urls})
    procedure=obj({**strings('applicationFlow roundsAndOpenDates materials essays references applicationFeeOriginal testsAndInterview offerRelease depositAndDeadline acceptanceAndEnrollment specialRules choiceRestrictions'),'sources':urls})
    lingnan=obj({**strings('relationshipSummary caseSummary evidenceStatus fitAnalysis analysisBasis'),'caseIds':array(string)})
    mext=obj({**strings('nameAsPublished awardTypeOriginal cultivationBasis intakeYear sourceYear'),'intakeAvailability':enum('closed','unknown','verify_current_portal'),'durationMonths':num,'costs':cost,'applicationProcess':procedure,'workVisa':visa,'lingnan':lingnan,'legacyProgramId':nullable,'legacyProgram':{'anyOf':[ref('rawFields'),{'type':'null'}]},'ruleIds':array(string),'sourceFields':ref('rawFields')})
    defs['masterProgram']=obj({'id':{'type':'string','pattern':'^masters\\.[A-Za-z0-9_$-]+$'},'kind':{'const':'master'},'schoolId':string,'name':string,'identity':obj({'college':string,'degreeLevel':{'const':'master'},'degreeType':string,'cultivationType':string,'discipline':string,'careerTracks':array(string,1)}),'delivery':obj(strings('campus format duration intake stem tuitionAndCosts2027 legacySummary')),'curriculum':obj(strings('courseworkAndQuantIntensity practicumAndCapstone classProfile')),'admissions':obj({'gpa':obj(strings('hardRequirement competitiveReference')),**strings('researchAndThesis internshipAndWorkExperience recommendations prerequisites lingnanFitAndPreparation undergraduateMajorRestriction standardizedTests englishProficiency internationalStudentEligibility applicationRoundsAndDeadlines2027 otherMaterials evidenceExcerpt'),'sources':urls,'sourceIds':sourceids}),'outcomes':obj({**strings('reportCohort industries roles employers regions employmentResults salaryAndBasis internationalStudentEvidence summary'),'evidenceType':enum('项目独立报告','官方合并专业硕士报告','项目官网就业页','官方PhD placement','官网未公开'),'sources':urls,'sourceIds':sourceids}),'recommendation':obj({'level':enum('重点关注','有条件关注','待核验'),'infoStatus':enum('已核验','待核验'),'riskNotes':string}),'provenance':obj({**strings('sourceUrl sourceDescription pageVerifiedAt fieldsVerifiedAt lineageId changeNote schoolSourceRecordId sourceRecordId'),'recordOrigin':enum('original','new','derived')}),'europe':mext})
    pext=obj({'qualificationEvidence':obj({'classification':enum('explicit','exception'),'officialEvidence':string,'sources':urls,'verifiedAt':string}),**strings('routeType intakeYear duration startDate researchProposal writingSample interview applicationFlow progressionConditions fundingOriginal tuitionOriginal fundingDuration fundingCnyReference assistantships'),'additionalVerificationSources':urls,'sourceFields':ref('rawFields')})
    pp={**strings('evidenceExcerpt sourceUrl riskNotes fieldsVerifiedAt lineageId sourceRecordId'),'sources':urls,'sourceIds':sourceids,'infoStatus':enum('已核验','待核验'),'primarySourceId':{'type':'string','pattern':'^src\\.[a-f0-9]{12}$'}}
    defs['doctoralProgram']=obj({'id':{'type':'string','pattern':'^phd\\.[A-Za-z0-9_$-]+$'},'kind':{'const':'doctoral'},'schoolId':string,'name':string,'cultivationType':{'const':'本科直博（PhD）'},'college':string,'discipline':string,'researchAreas':string,'admission':obj(strings('directBachelorEligibility gpaRequirement researchAndWriting prerequisites academicRecommendations standardizedTests englishProficiency supervisorContactPolicy deadline2027 lingnanResearchFit')),'funding':obj(strings('guaranteeAndDuration tuitionWaiverAndStipend')),'outcomes':obj(strings('academicPlacement')),'provenance':obj(pp,[k for k in pp if k!='primarySourceId']),'europe':pext})
    defs['archivedProgram']=obj({'id':{'type':'string','pattern':'^archived\\.[A-Za-z0-9_$-]+$'},'kind':{'const':'archived'},'schoolId':nullable,**strings('schoolName programName originalDegreeLevel category reason originalRecordId verifiedAt sourceGroup sourceRecordId'),'replacement':nullable,'sourceUrl':nullable,'evidenceUrls':urls,'europe':obj({'qualificationClassification':string,'sourceIds':sourceids,'sourceFields':ref('rawFields')})})
    defs['source']=obj({'id':{'type':'string','pattern':'^src\\.[a-f0-9]{12}$'},'url':ref('url'),'host':string,'references':array(obj({'entityType':enum('master','doctoral','archived','school','applicationRule','case'),'entityId':string,'fields':array(string,1)}),1)})
    defs['applicationRule']=obj({'id':string,'kind':{'const':'applicationRule'},**strings('programId legacyRuleId legacyProgramId intakeYear category stage systemAction applicability title detail sourceTitle sourceSection checkedOn'),'relatedProgramId':nullable,'requirementLevel':enum('必需','建议','待核实'),'evidenceClass':enum('官方硬性要求','官方建议','待核验'),**{k:nullable for k in ('applicabilityKey','alternativeGroup','alternativeOption','studentField','comparison','thresholdUnit','thresholdText','eventDatetime')},'thresholdNumber':num,'sources':urls,'sourceIds':sourceids,'reconciliation':obj({'status':enum('consistent','conflict','snapshot_review','retained'),'note':string,'evaluationStatus':enum('待人工核验','保留适用规则'),'isAdmissionGate':boolean,'provisional':boolean}),'legacyFields':ref('rawFields')})
    defs['case']=obj({'id':string,'kind':{'const':'case'},'schoolId':string,'programId':nullable,'candidateProgramId':nullable,'legacyEvidenceId':nullable,**strings('evidenceType evidenceScope evidenceClass verificationStatus relationshipType resultStatus summary undergraduateBackground academicScore languages standardizedTests experience verifiedAt targetIntakeYear'),'sourcePublishedDate':nullable,'sources':urls,'sourceIds':sourceids,'derivedFrom':enum('legacy_csv','workbook_summary'),'overlapWithLegacyCaseIds':array(string),'legacyFields':{'anyOf':[ref('rawFields'),{'type':'null'}]}})
    defs['scopeItem']=obj(strings('topic verifiedAt note description'))
    defs['summaryItem']=obj({'metric':string,'value':{'type':['number','string']}})
    for name,item in [('schoolsFile','school'),('masterFile','masterProgram'),('doctoralFile','doctoralProgram'),('archiveFile','archivedProgram'),('sourcesFile','source'),('scopeFile','scopeItem'),('summaryFile','summaryItem'),('rulesFile','applicationRule'),('casesFile','case')]:defs[name]={'type':'array','items':ref(item)}
    defs['chunk']=obj({'chunkId':string,'documentId':string,'entityType':enum('school','master','doctoral'),'entityId':string,'section':string,'title':string,'text':string,'sourceIds':sourceids,'metadata':{'type':'object','required':['isActive','schoolId'],'properties':{'isActive':boolean,'schoolId':string},'additionalProperties':True}})
    return {'$schema':'https://json-schema.org/draft/2020-12/schema','$id':'https://github.com/wyiqin00-cloud/masters-match/data/europe/schema.json','title':'欧洲硕士项目定位与本科直博数据集','description':'共同结构沿用北美1.0.0；欧洲扩展字段及来源登记见field_mapping.json；未知值明确表达。','$defs':defs}


def make_manifest():
    summary=json.loads((DATA/'base_summary.json').read_text()); counts={i['metric']:i['value'] for i in summary}
    source=json.loads((DATA/'data_quality.json').read_text())['reconciliation']['input']
    data={}
    for p in sorted(DATA.rglob('*')):
        if not p.is_file() or p==DATA/'manifest.json':continue
        relative=p.relative_to(DATA).as_posix(); records=None
        if p.suffix=='.jsonl':records=len(p.read_text().splitlines())
        elif p.suffix=='.json':
            v=json.loads(p.read_text());records=len(v) if isinstance(v,list) else None
        data[relative]={'path':relative,'records':records,'bytes':p.stat().st_size,'sha256':digest(p)}
    write('manifest.json',{'datasetId':'europe-masters-match','schemaVersion':'1.0.0-europe.1','generatedAt':datetime.now(timezone.utc).isoformat(timespec='seconds'),'source':source,'scope':{'targetIntake':'2027/28','countries':sorted({x['country'] for x in json.loads((DATA/'schools.json').read_text())}),'rankingBasis':['QS 2027世界排名','FT 2026 MiM/MiF pre-experience','岭院合作及公开升学记录','经管学科相关性']},'counts':counts,'files':list(data.values()),'integrity':{'validationRequired':True,'hashAlgorithm':'SHA-256','excludedSelf':'manifest.json','validationReportLocation':'../../validation_report.json'}})


def main():
    parser=argparse.ArgumentParser(description=__doc__); parser.add_argument('--workbook',type=Path,default=ROOT.parent/'硕士升学项目总表（岭院通用版）.xlsx');parser.add_argument('--legacy-dir',type=Path,default=ROOT.parent/'LSE 2027-28 三表导入'); args=parser.parse_args()
    DATA.mkdir(parents=True,exist_ok=True); wb=load_workbook(args.workbook,read_only=True,data_only=True)
    rows_m=sheet(wb,'硕士项目总表');rows_s=sheet(wb,'院校总表');rows_p=sheet(wb,'博士项目总表');mappings=sheet(wb,'北美字段对照');wb.close()
    old_p=read_csv(args.legacy_dir/'01_programs.csv');old_r=read_csv(args.legacy_dir/'02_application_rules.csv');old_c=read_csv(args.legacy_dir/'03_cases_and_partnerships.csv')
    assert len(mappings)==116, '字段对照表数量与本次交付基准不同'
    registry=Registry();program_map={}; legacy_for={};key_map={}; school_alias={normalize_name(r['学校中文名']):r['院校ID'] for r in rows_s};school_alias[normalize_name('伦敦政治经济学院')]='london-school-of-economics-and-political-science'
    for old in old_p:
        school=school_alias.get(normalize_name(old['institution'])); matches=[r for r in rows_m if r['院校ID']==school and normalize_name(r['官方英文项目名'])==normalize_name(old['program_name_en'])]
        if len(matches)!=1:raise ValueError(f"Old programme cannot be mapped unambiguously: {old['program_id']}, {len(matches)} candidates")
        pid=matches[0]['项目ID'];program_map[old['program_id']]=pid;legacy_for[pid]=old;key_map[old['program_id'].split('-')[0]]=school
    masters=[build_master(r,legacy_for.get(r['项目ID']),registry) for r in rows_m]; by_program={p['id']:p for p in masters}; rows_by_id={r['项目ID']:r for r in rows_m}
    doctoral=[]; archived=[]; decisions=[]
    for r in rows_p:
        q=qualification(r); retained=q['status'] in ('explicit','exception');dest=build_doctoral(r,q,registry) if retained else archive(r,q,registry);(doctoral if retained else archived).append(dest)
        decisions.append({'originalId':r['博士项目ID'],'entityId':dest['id'],'name':st(r['项目名称']),'schoolId':r['院校ID'],'classification':q['status'],'reason':q['reason'],'sources':q['sources'],'originalStatus':st(r['资格状态'])})
    schools=[build_school(r,i,masters,doctoral,registry) for i,r in enumerate(rows_s,1)]
    rules=[convert_rule(r,program_map,rows_by_id,registry) for r in old_r]
    cases=[csv_case(r,program_map,by_program,key_map,registry) for r in old_c]
    for r,p in zip(rows_m,masters):
        for f in ('岭院关联与申请案例','公开录取案例详表','第二轮新增公开录取案例（来源及证据等级）'):
            e=workbook_evidence(r,p,f,registry)
            if e:cases.append(e)
    for r,s in zip(rows_s,schools):
        if url_list(r['岭院来源']):
            row=dict(r);row['岭院合作／校友证据']=joined(r['岭院合作／校友证据'],r['岭院来源']);e=workbook_evidence(row,dict(s,kind='school'),'岭院合作／校友证据',registry)
            if e:cases.append(e)
    legacy_cases=[c for c in cases if c['derivedFrom']=='legacy_csv']
    for case in cases:
        case['overlapWithLegacyCaseIds']=[c['id'] for c in legacy_cases if case['derivedFrom']=='workbook_summary' and c['schoolId']==case['schoolId'] and set(c['sources'])&set(case['sources'])]
    for rule in rules:by_program[rule['programId']]['europe']['ruleIds'].append(rule['id'])
    for case in cases:
        for pid in dict.fromkeys([case['programId'],case['candidateProgramId']]):
            if pid:by_program[pid]['europe']['lingnan']['caseIds'].append(case['id'])
    sources=registry.finish()
    for name,obj in [('schools.json',schools),('programs.json',masters),('doctoral_programs.json',doctoral),('archived_programs.json',archived),('sources.json',sources),('application_rules.json',rules),('cases_and_partnerships.json',cases)]:write(name,obj)
    # Field-level rule conflicts and historical fee/length reconciliation.
    old_diff=[]
    for old in old_p:
        p=by_program[program_map[old['program_id']]];cost=p['europe']['costs'];
        for k,oldv,newv,tol in [('duration_months',number(old['duration_months']),p['europe']['durationMonths'],0),('tuition_total_cny_estimate',number(old['tuition_total_cny_estimate']),cost['tuitionCnyEstimate'],100),('total_budget_cny_estimate',number(old['total_budget_cny_estimate']),cost['totalBudgetCnyEstimate'],100)]:
            if oldv is not None and newv is not None and abs(oldv-newv)>tol:old_diff.append({'legacyProgramId':old['program_id'],'currentProgramId':p['id'],'field':k,'old':oldv,'latest':newv,'resolution':'最新Excel当前主值；旧CSV原值和来源保留，预算版本/假设可能不同'})
    master_gaps,master_counts=missing_report(masters,['identity','delivery','curriculum','admissions','outcomes','recommendation']);phd_gaps,phd_counts=missing_report(doctoral,['admission','funding','outcomes','europe']);
    conflicts=[{'ruleId':r['id'],'legacyRuleId':r['legacyRuleId'],'programId':r['programId'],'resolution':r['reconciliation']['note'],'status':'待人工核验；最新Excel主记录优先'} for r in rules if r['reconciliation']['status']=='conflict']
    quality={'reconciliation':{'input':{'system':'Excel + historical CSV','workbook':args.workbook.name,'workbookSha256':digest(args.workbook),'legacyFiles':[{'name':p.name,'sha256':digest(p)} for p in sorted(args.legacy_dir.glob('0*.csv'))],'tables':[{'logicalName':n,'records':len(v)} for n,v in [('schools',rows_s),('programs',rows_m),('phd',rows_p),('mapping',mappings)]]},'originalSchools':len(rows_s),'originalMasters':len(rows_m),'originalDoctoralPaths':len(rows_p),'legacyPrograms':len(old_p),'legacyRules':len(old_r),'legacyCases':len(old_c),'legacyProgramMap':program_map,'legacyRulesInherited':len(rules),'legacyCasesInherited':sum(x['derivedFrom']=='legacy_csv' for x in cases),'doctoralDecisions':decisions,'legacyNumericalDifferences':old_diff,'ruleConflicts':conflicts,'legacyPrecisionPolicy':'人民币差距100元以内视为万元四舍五入；其余数值差异保留两值；当前Excel主值优先。旧规则缺少可直接对比项时保留条件，不推断无冲突。'},
       'counts':{'masterStatuses':dict(Counter(x['recommendation']['infoStatus'] for x in masters)),'doctoralStatuses':dict(Counter(x['provenance']['infoStatus'] for x in doctoral)),'doctoralEligibility':dict(Counter(x['classification'] for x in decisions)),'archiveCategories':dict(Counter(x['category'] for x in archived)),'ruleReconciliation':dict(Counter(x['reconciliation']['status'] for x in rules)),'automatedAdmissionGateCandidates':sum(x['reconciliation']['isAdmissionGate'] for x in rules),'catalogueOnlyMasters':sum('目录／项目名称已查' in str(r['资料状态']) for r in rows_m),'legacyCaseOverlappingWorkbookSummaries':sum(bool(c['overlapWithLegacyCaseIds']) for c in cases),'mastersWithStructuredLegacyRules':len({r['programId'] for r in rules})},'unresolvedPrograms':master_gaps,'unresolvedDoctoralPrograms':phd_gaps,'uncertainValueCounts':{'master':master_counts,'doctoral':phd_counts},'limitations':['待核验条目是资料缺口，不能作为不符合门槛。','已核验状态只表示核心/部分字段有原始证据，仍存在逐项缺口。','部分博士记录是同一完整培养项目的不同路径，路径记录数并非独立授予学位数。','源信息中的第三方公开案例为匿名参考，案例摘要可能重复引用相同申请人，不计算录取率。','源ID为URL级，字段关联为原字段/已知归属，部分官网目录只能验证项目名称。','将所有234个硕士记录保留，包括2027当届申请已关闭记录；未确认有永久停招或完全重复记录。','只有旧CSV的26个项目有逐条结构化申请规则，其他项目在主库保留最新申请叙述与缺口，不能自动从自然语言推定硬性阈值。','浏览阶段实际读取北美学校59、硕士306、博士132；北美学校ID名单用于交叉校验。']}
    quality['feeCoverage']={'totalMasters':len(masters),'tuitionCnyAvailable':sum(x['europe']['costs']['tuitionCnyEstimate'] is not None for x in masters),'totalBudgetCnyAvailable':sum(x['europe']['costs']['totalBudgetCnyEstimate'] is not None for x in masters),'feeStatusCounts':dict(Counter(x['europe']['costs']['tuitionStatus'] for x in masters)),'missingTuition':[{'id':x['id'],'schoolId':x['schoolId'],'name':x['name'],'reason':'本轮未取得适用全日制中国大陆/国际学生官方完整费率，保留缺口','sources':x['europe']['costs']['tuitionSources']} for x in masters if x['europe']['costs']['tuitionCnyEstimate'] is None],'budgetEstimation':'统一2026-12-18参考汇率；原币学费按公布年份与适用轨道，生活费、附加费用及次年涨价为规划假设。学费未知则不计算完整总费用。'}
    fee_index=[(p,p['europe']['costs']) for p in masters]
    coverage=quality['feeCoverage']
    coverage.update({'applicationFeeCnyAvailable':sum(c['applicationFeeCnyEstimate'] is not None for p,c in fee_index),
                     'applicationFeeStatusCounts':dict(Counter(c['applicationFeeStatus'] for p,c in fee_index)),
                     'livingCostScenarioAvailable':sum(c['budgetBreakdownCny']['livingLow'] is not None and c['budgetBreakdownCny']['livingHigh'] is not None for p,c in fee_index),
                     'livingCostStatusCounts':dict(Counter(c['livingCostStatus'] for p,c in fee_index)),
                     'housingSeparateEvidenceAvailable':sum(bool(c['housingSources']) for p,c in fee_index),
                     'missingApplicationFee':[{'id':p['id'],'schoolId':p['schoolId'],'name':p['name'],'status':c['applicationFeeStatus'],'sources':c['applicationFeeSources']} for p,c in fee_index if c['applicationFeeCnyEstimate'] is None],
                     'housingSeparatePending':[{'id':p['id'],'schoolId':p['schoolId'],'name':p['name'],'status':c['housingOriginal']} for p,c in fee_index if not c['housingSources']],
                     'checklistBaseline':{'document':'missing-data-checklist.md','mainCommit':'d1aa8e8fae3639e51233c77c594fa7ca9eb211dd','tuitionPending':170,'applicationFeePending':164,'structuredTotalBudgetMissing':199,'livingAccommodationTextMissing':187,'structuredTuitionCnyMissing':172,'applicationFeeAmountMissingIncludingOtherUnknownText':166},
                     'comparisonNote':'清单学费170条为旧文字待核，旧结构化人民币学费缺172条。现有金额与当届核验状态分开统计。申请费旧清单164条，另2条原文明确未核金额。生活情景覆盖不代表校方单独住房报价已核。'})
    # Explicit absent/unknown text count per Excel field. Mixed known/uncertain text is
    # retained and remains separately represented in uncertainValueCounts.
    missing_prefixes=('待核','尚未核','未核验','未取得','官网未公开','未公开','暂未')
    quality['masterFieldCoverage']={
        'definition':'空值或以待核/未公开等缺口状态开头的原字段；包含部分资料的混合文本另见uncertainValueCounts；有文本不表示事实已完整核验。',
        'total':len(rows_m),
        'fields':{field:{'missingOrUnknown':sum(row.get(field) is None or not str(row.get(field)).strip() or str(row.get(field)).strip().startswith(missing_prefixes) for row in rows_m)} for field in rows_m[0]}
    }
    write('data_quality.json',quality)
    write('schema.json',make_schema())
    write('field_mapping.json',{'reference':REFERENCE,'previousComparisonCount':len(mappings),'tables':[{'logicalName':key,'baseTableName':cn,'fields':[{'sourceField':r['欧洲原字段'],'targetPath':('name' if r['北美 JSON 字段路径']=='identity.name' else r['北美 JSON 字段路径']),'type':'参见schema共同类型；扩展保留原始口径','notes':joined(r['第二轮字段／处理方式'],r['对比状态'],r['说明／来源'])} for r in mappings if r['实体']==group]} for key,cn,group in [('schools','院校总表','院校'),('programs','硕士项目总表','硕士'),('phd','博士项目总表','博士')]],'comparisonRows':[raw_fields(r) for r in mappings],'extensions':{'europe.sourceFields':'原Excel所有字段，空白以待核验文本表达；只存脱敏数据。','europe.costs':'原币及人民币数值，单位元，tuitionYear、tuitionStatus、tuitionSources为收费适用年份、状态和来源；budgetStatus、budgetSources为预算估算状态及生活费来源；exchangeRateSources为汇率来源，申请费保留原币金额、币种、人民币估算、年份和来源；住宿及生活费另有明确来源、状态与稳定来源ID；budgetBreakdownCny保留预算测算分项，包括学费、已知申请费、其他校方费用、生活区间、签证交通预留与学费涨价预留；缺失金额null。','europe.applicationProcess':'详细申请流程、材料、文书、面试、押金及入学手续。','europe.lingnan':'合作/录取线索、caseIds、适配分析和依据；不作录取门槛。','europe.legacyProgram':'26条旧记录的全部原始字段，旧ID映射保留。','application_rules.json':'885条规则，原CSV字段完整保留；规范化ID与阈值，原适用条件、替代组、阶段；reconciliation明确冲突、历史快照、自动门槛候选。','cases_and_partnerships.json':'62条旧证据及Excel有源摘要；programId仅直接项目明确关联，candidateProgramId仅线索。','doctoral.europe.qualificationEvidence':'explicit/exception，官方资格证据、时间；共同cultivationType保持本科直博（PhD）。','archived.europe':'原博士行与资格未入库原因。','counts.masterUnclassified':'培养类型尚待核实；不计为授课/研究，但计入硕士总数。','sources.references.fields':'来源实体与字段路径；新增school、applicationRule、case类型。','delivery.stem':'欧洲不适用美国OPT字段，保留共同字段并明确不适用。','europe.intakeAvailability':'closed、unknown、verify_current_portal均为原核验时间快照，申请时查学校。','europe.sourceFields和legacyFields':'保留历史文本、未知及脱敏；事实主库负责当前规范化值，正式推荐不能直接把历史快照当硬门槛。'}})
    scope=[('地区与年份','欧洲含英国及欧洲大陆，目标2027/28；保留历史费用或规则的适用年份。'),('院校入选','QS世界前50、经管强校、FT MiM/MiF pre-experience、岭院公开合作与去向；有待核排名/合作保留缺口。'),('硕士录入','保留最新Excel234条；已截止只代表当届快照，项目存在性不等于开放申请。'),('本科直博','仅收录明确本科可直接申请或优秀本科例外申请完整培养路径；必须先获硕士或未知者归档。'),('来源','学校招生、官方费用及就业报告优先；排名机构、岭院官方资料、第三方匿名案例分别标识。'),('旧CSV','用学校ID＋英文项目名匹配，原ID留存；与当前Excel明确冲突时当前优先并要求人工核验。'),('隐私','保留匿名背景、公开出处及机构，去除直接身份、私密数据和凭证；不计算录取概率。'),('检索','仅从主记录、规则及已关联证据派生；归档不进入正式博士索引；检索层不可作为事实源。'),('兼容','北美共同定义和字段路径兼容；欧洲扩展见schema和映射。'),('货币','保存原币/人民币估算、日期、汇率、费用统计基础；未知用null且描述待核。'),('核验','2026-12-18数据快照。部分候选仅官网目录核验，不意味着满足录取资格；项目官方来源及证据缺口列明。')]
    write('scope_and_sources.json',[{'topic':a,'verifiedAt':SCHEMA_DATE,'description':b,'note':REFERENCE if a=='兼容' else '来源及逐项口径见事实主库与sources.json'} for a,b in scope])
    counts={'schools':len(schools),'masters':len(masters),'doctoralPrograms':len(doctoral),'archivedPrograms':len(archived),'sources':len(sources),'applicationRules':len(rules),'casesAndPartnerships':len(cases),'originalDoctoralPaths':len(rows_p),'legacyPrograms':len(old_p),'legacyRules':len(old_r),'legacyCases':len(old_c),'doctoralExplicit':sum(d['europe']['qualificationEvidence']['classification']=='explicit' for d in doctoral),'doctoralException':sum(d['europe']['qualificationEvidence']['classification']=='exception' for d in doctoral),'masterUnclassified':sum(s['counts']['masterUnclassified'] for s in schools),'catalogueOnlyMasters':quality['counts']['catalogueOnlyMasters']}
    write('base_summary.json',[{'metric':k,'value':v} for k,v in counts.items()])
    write('taxonomies.json',{'countries':sorted({s['country'] for s in schools}),'masterDegreeLevels':sorted({p['identity']['degreeType'] for p in masters}),'masterCultivationTypes':sorted({p['identity']['cultivationType'] for p in masters}),'careerTracks':sorted({c for p in masters for c in p['identity']['careerTracks']}),'disciplines':sorted({p['identity']['discipline'] for p in masters}),'recommendationLevels':['待核验','有条件关注','重点关注'],'informationStatuses':['已核验','待核验'],'employmentEvidenceTypes':['项目独立报告','官方合并专业硕士报告','项目官网就业页','官方PhD placement','官网未公开'],'doctoralInformationStatuses':['已核验','待核验'],'doctoralEligibility':['explicit','exception'],'archiveCategories':sorted({x['category'] for x in archived}),'ruleEvidenceClasses':['官方硬性要求','官方建议','待核验','第三方录取案例','竞争性参考','分析判断'],'northAmericaSchoolIdsReference':NORTH_SCHOOL_IDS,'reference':REFERENCE})
    print(json.dumps(counts,ensure_ascii=False))


if __name__=='__main__':main()
