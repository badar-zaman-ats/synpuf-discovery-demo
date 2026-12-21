import re, subprocess, sys, os, urllib.request
OUT = sys.argv[1]; ZIPS = os.path.join(OUT, "zips"); os.makedirs(ZIPS, exist_ok=True)
PAGE = "https://www.cms.gov/data-research/statistics-trends-and-reports/medicare-claims-synthetic-public-use-files/cms-2008-2010-data-entrepreneurs-synthetic-public-use-file-de-synpuf/de10-sample-%d"
def names(n):
    return [f"DE1_0_{y}_Beneficiary_Summary_File_Sample_{n}.zip" for y in (2008,2009,2010)] + \
      [f"DE1_0_2008_to_2010_{k}_Sample_{n}{s}.zip" for k,ss in (("Inpatient_Claims",[""]),("Outpatient_Claims",[""]),("Carrier_Claims",["A","B"]),("Prescription_Drug_Events",[""])) for s in ss]
def get(url):
    req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0"})
    return urllib.request.urlopen(req, timeout=60).read().decode("utf8","replace")
def is_zip(p):
    try:
        with open(p,"rb") as f: return f.read(2)==b"PK" and os.path.getsize(p)>1000
    except OSError: return False
missing=[]; ok=0
for n in range(1,21):
    try: html = get(PAGE % n)
    except Exception as e: html=""; print("page fail",n,e,flush=True)
    links = {}
    for h in re.findall(r'href="([^"]+\.zip)"', html, re.I):
        links.setdefault(h.rsplit("/",1)[1].lower(), []).append(h)
    for nm in names(n):
        dest = os.path.join(ZIPS, nm)
        if is_zip(dest): ok+=1; continue
        cands=[]
        for h in links.get(nm.lower(), []):
            cands.append(h if h.startswith("http") else "https://www.cms.gov"+h)
        cands += ["https://downloads.cms.gov/files/"+nm,
                  "https://www.cms.gov/Research-Statistics-Data-and-Systems/Downloadable-Public-Use-Files/SynPUFs/Downloads/"+nm,
                  "https://www.cms.gov/research-statistics-data-and-systems/downloadable-public-use-files/synpufs/downloads/"+nm.lower(),
                  "https://www.cms.gov/research-statistics-data-and-systems/statistics-trends-and-reports/synpufs/downloads/"+nm.lower()]
        done=False
        for u in cands:
            for attempt in range(3):
                r = subprocess.run(["curl","-sL","--fail","-C","-","--retry","2","-A","Mozilla/5.0","-o",dest+".part",u])
                if r.returncode==0 and is_zip(dest+".part"):
                    os.replace(dest+".part",dest); done=True; break
                if r.returncode in (22,): break
                if os.path.exists(dest+".part") and not is_zip(dest+".part") and r.returncode==0: os.remove(dest+".part"); break
            if done: break
            if os.path.exists(dest+".part") and r.returncode==22: os.remove(dest+".part")
        if done: ok+=1; print("OK",nm,os.path.getsize(dest),flush=True)
        else: missing.append(nm); print("MISSING",nm,flush=True)
print(f"DONE {ok}/160 missing={len(missing)}",flush=True)
open(os.path.join(OUT,"missing_files.txt"),"w").write("\n".join(missing))
