import math, random, wave, struct
SR=16000
def write(path, s):
    with wave.open(path,'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b''.join(struct.pack('<h', max(-32767,min(32767,int(v*32767)))) for v in s))
def noise(n,a): return [random.uniform(-a,a) for _ in range(n)]
def phrase(dur=0.9, f0=165, syllables=3, amp=0.28, contour=1.0):
    n=int(dur*SR); out=[]; syl=max(1,n//syllables)
    for i in range(n):
        t=i/SR; k=min(syllables-1,i//syl); pos=(i-k*syl)/syl
        env=min(1.0,pos*8)*min(1.0,(1-pos)*8)
        f=f0*(1+0.12*math.sin(2*math.pi*contour*t))
        s=0.6*math.sin(2*math.pi*f*t)+0.3*math.sin(2*math.pi*f*2.4*t)+0.15*math.sin(2*math.pi*f*4.1*t)
        out.append(amp*env*s+random.uniform(-0.03,0.03))
    return out
def resample(x, factor):
    out=[]; i=0.0
    while i < len(x)-1:
        k=int(i); frac=i-k
        out.append(x[k]*(1-frac)+x[k+1]*frac)
        i+=factor
    return out
def addnoise(x, amp): return [v+random.uniform(-amp,amp) for v in x]
def gain(x,g): return [v*g for v in x]
A = phrase()
write('tmpl.wav', A)
write('pos_noise.wav', addnoise(A, 0.05))
write('pos_quiet.wav', gain(A, 0.35))
write('pos_loud.wav', gain(A, 1.6))
write('pos_pitch.wav', resample(A, 1.08))
write('pos_speed.wav', resample(A, 0.92))
B = phrase(dur=0.9, f0=225, syllables=2, contour=1.7)
write('neg_phraseB.wav', B)
write('neg_phraseB_noise.wav', addnoise(B, 0.05))
C = phrase(dur=1.2, f0=140, syllables=4, contour=0.6)
write('neg_phraseC.wav', C)
write('neg_noise.wav', noise(int(0.9*SR), 0.08))
write('neg_silence_tone.wav', [0.2*math.sin(2*math.pi*440*i/SR) for i in range(int(0.9*SR))])
print('ok')
