"""Enforce the shared display contract on new AI service proposals, before preview."""
import math

def review(proposal):
    if not isinstance(proposal,dict) or not isinstance(proposal.get('elements'),list):
        return proposal
    issues=[]
    adjusted=0
    for index,layer in enumerate(proposal['elements'],1):
        if not isinstance(layer,dict):
            raise ValueError('图层格式无效，请重新生成')
        if layer.get('locked') or layer.get('type') not in ('text','card'):
            continue
        def number(key,default):
            try:
                value=float(layer.get(key,default))
            except (ValueError,TypeError,OverflowError):
                return default
            return value if math.isfinite(value) else default
        font=min(72,max(32,round(number('fontSize',32))))
        style=dict(color='#ffffff',background='transparent' if layer['type']=='text' else '#ffffff30',fontSize=font)
        adjusted+=any(layer.get(k)!=v for k,v in style.items())
        layer.update(style)
        x,y,w,h=[number(k,0) for k in ('x','y','w','h')]
        if x<32 or y<32 or x+w>568 or y+h>768 or w<=0 or h<font:
            issues.append(f'图层 {index} 需检查安全区或文字裁切')
    proposal['designReview']={'contract':'optical-v2','adjusted':adjusted,'warnings':issues}
    notes=proposal.get('notes')
    proposal['notes']=(notes if isinstance(notes,list) else [])+[f'光波导样式已调整 {adjusted} 层，需预览横竖屏。',*issues]
    return proposal
