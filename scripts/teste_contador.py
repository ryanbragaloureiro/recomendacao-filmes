"""Verificação visual do contador expansível e identidade, sem alterar o banco."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='C:/Program Files/Google/Chrome/Application/chrome.exe',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':900})
    page.goto('http://127.0.0.1:8000/',wait_until='domcontentloaded')
    expect(page).to_have_title('Queryboxd — Seu próximo filme começa aqui')
    expect(page.locator('.header .wordmark')).to_contain_text('Queryboxd')
    for width in [1440,320]:
        page.set_viewport_size({'width':width,'height':900})
        for count in [0,1,12,200]:
            page.evaluate('(n)=>localStorage.setItem("entreplanos-lista",JSON.stringify(Array.from({length:n},(_,i)=>i+1)))',count)
            page.reload(wait_until='domcontentloaded')
            badge=page.locator('#saved-count')
            expect(badge).to_have_text(str(count))
            expect(badge).to_have_attribute('aria-label',f'{count} '+('filme salvo' if count==1 else 'filmes salvos'))
            assert badge.evaluate('el=>{const r=document.createRange();r.selectNodeContents(el);const a=r.getBoundingClientRect(),b=el.getBoundingClientRect();return a.left>=b.left&&a.right<=b.right&&a.top>=b.top&&a.bottom<=b.bottom}')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.screenshot(path=str(root/f'test-results/queryboxd-{width}.png'))
    browser.close()
print('PASS Queryboxd e contador 0/1/12/200 em desktop e celular')
