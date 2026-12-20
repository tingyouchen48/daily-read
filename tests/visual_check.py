"""Optional local QA, requires PySide6. Render a local fixture at phone and desktop sizes."""
import os
import time
from preview import out
os.environ["QT_QPA_PLATFORM"] = "offscreen"
os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = "--single-process --disable-gpu --disable-gpu-compositing"
os.environ["QT_QUICK_BACKEND"] = "software"
from PySide6.QtCore import QUrl
from PySide6.QtWidgets import QApplication
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWebEngineCore import QWebEngineSettings

app = QApplication([])
view = QWebEngineView()
view.settings().setAttribute(QWebEngineSettings.WebAttribute.ShowScrollBars, False)
view.loadFinished.connect(lambda ok: print('loaded',ok))
view.resize(412, 880)
view.show()
view.load(QUrl.fromLocalFile(str(out/"preview.html")))

def wait(seconds):
    start = time.monotonic()
    while time.monotonic() - start < seconds:
        app.processEvents()
        time.sleep(0.012)

def test(name, action):
    view.page().runJavaScript(action)
    wait(.54)
    view.grab().save(str(out/(name+".png")))
    values = []
    view.page().runJavaScript("document.documentElement.scrollWidth", values.append)
    wait(.1)
    assert values == [view.width()], (name, values)
    print(name, values[0])

def check(expression):
    results = []
    view.page().runJavaScript("Boolean("+expression+")", results.append)
    wait(.1)
    assert results == [True], expression

wait(1.4)
test('main', 'void 0')
check("document.querySelector('h1').innerText && document.querySelector('#cover').naturalWidth")
test('tap', """document.querySelector('[data-key=hiss]').click(); document.querySelector('#explain').click()""")
check("document.querySelector('dialog[open] .explain:not([hidden])')")
view.page().runJavaScript("document.querySelector('#known').click()")
check("!document.querySelector('[data-key=hiss]').classList.contains('learning')")
view.page().runJavaScript("document.querySelector('#known').click()")
check("document.querySelector('[data-key=hiss]').classList.contains('learning')")
test('book', """document.querySelector('#close').click();document.querySelector('#book').click()""")
test('archive', """document.querySelector('#close').click();document.querySelector('#archive').click()""")
test('hardware', """document.querySelector('[data-id="2026-12-18"]').click()""")
test('selection', """const r = document.createRange(); r.selectNodeContents(document.querySelector('.sentence'));
getSelection().removeAllRanges(); getSelection().addRange(r)""")
check("!document.querySelector('#selection').hidden")
view.page().runJavaScript("document.querySelector('#selection').click()")
check("document.querySelector('dialog[open] .meaning').textContent.length>0")
view.page().runJavaScript("document.querySelector('#close').click()")
test('settings', """document.querySelector('#settings').click()""")
test('large', """document.querySelector('[data-value=XL]').click();
document.querySelector('[data-value=sepia]').click();
document.querySelector('[data-toggle=bilingual]').click();
document.querySelector('#close').click()""")
check("document.querySelector('#reading .zh:not([hidden])')")
test('back', """document.querySelector('#settings').click();
document.querySelector('[data-value=M]').click();
document.querySelector('[data-value=dark]').click();
document.querySelector('[data-toggle=bilingual]').click();
document.querySelector('#close').click()""")
view.resize(1280, 940)
test('desktop', """document.querySelector('#close').click();document.querySelector('#today').click()""")
