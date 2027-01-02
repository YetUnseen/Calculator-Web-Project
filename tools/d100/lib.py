import os,time,pyarrow as pa,pyarrow.parquet as pq,pyarrow.fs as fs,pyarrow.compute as pc
from urllib.parse import urlparse
from concurrent.futures import ThreadPoolExecutor
P=urlparse(os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy') or '')
S3=fs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=dict(scheme='http',host=P.hostname,port=P.port,**({'username':P.username,'password':P.password} if P.username else {})) if P.hostname else None,**({'tls_ca_file_path':os.environ['SSL_CERT_FILE']} if os.environ.get('SSL_CERT_FILE') else {}))
from road import HERE
BOX=HERE['box']
def fetch(theme,kind,columns,box=BOX):
    root=f'overturemaps-us-west-2/release/2026-12-16.0/theme={theme}/type={kind}'
    files=[f.path for f in S3.get_file_info(fs.FileSelector(root)) if f.size]
    def look(path):
        for t in range(4):
            try:
                f=pq.ParquetFile(S3.open_input_file(path)); m=f.metadata
                names=[m.row_group(0).column(i).path_in_schema for i in range(m.num_columns)]
                ix=[names.index('bbox.'+k) for k in('xmin','ymin','xmax','ymax')]
                want=[]
                for g in range(m.num_row_groups):
                    r=m.row_group(g); s=[r.column(i).statistics for i in ix]
                    if s[0].min<box[2] and s[2].max>box[0] and s[1].min<box[3] and s[3].max>box[1]: want.append(g)
                return path,want
            except Exception as e: err=e; time.sleep(1+t)
        raise err
    with ThreadPoolExecutor(12) as ex: found=[r for r in ex.map(look,files) if r[1]]
    print(kind,len(files),'files',[(p[-30:],len(w)) for p,w in found],flush=True)
    def get(job):
        path,g=job
        for t in range(4):
            try:
                tb=pq.ParquetFile(S3.open_input_file(path),pre_buffer=True).read_row_group(g,columns=columns+['bbox'],use_threads=False); break
            except Exception as e: err=e; time.sleep(1+t)
        else: raise err
        b=tb['bbox'].combine_chunks()
        m=pc.and_(pc.and_(pc.less(b.field('xmin'),box[2]),pc.greater(b.field('xmax'),box[0])),pc.and_(pc.less(b.field('ymin'),box[3]),pc.greater(b.field('ymax'),box[1])))
        return tb.filter(m)
    with ThreadPoolExecutor(6) as ex: parts=list(ex.map(get,[(p,g) for p,w in found for g in w]))
    return pa.concat_tables(parts,promote_options='default')
