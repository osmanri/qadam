"""Задания из сборника «Тестовые вопросы для подготовки к ЕНТ по информатике» (Ибрагимова У.Б., Ибрагимова Н.Б., Шымкент, 2023).

Используются с разрешения авторов. Данные лежат в ubt_book.json (русский) и ubt_book_kk.json (казахский).
Каждый блок сборника — отдельный урок курса ҰБТ. Ключи ответов проверены; сомнительные задания
в курс не вошли. Если для блока нет казахского перевода, показывается русский текст.
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE_RU = "Задания по материалам сборника «Тестовые вопросы для подготовки к ЕНТ по информатике» (Ибрагимова У.Б., Ибрагимова Н.Б., Шымкент, 2023)."
SOURCE_KK = "Тапсырмалар «Информатикадан ЕНТ-ға дайындалуға арналған тест сұрақтары» жинағы бойынша (Ибрагимова У.Б., Ибрагимова Н.Б., Шымкент, 2023)."
TIP = ("Сначала разбери условие, затем проверь каждый вариант вручную — не угадывай.",
       "Алдымен шартты талда, содан кейін әр нұсқаны қолмен тексер — болжама.")

EX_DEFAULT = ("Ответ по материалам сборника.", "Жауап жинақ материалдары бойынша.")

# блоки без рисунка/таблицы, где в вопросах не обойтись без условия — оно показывается над вопросом
CTX_IN_QUIZ = {1, 11, 26, 28, 30, 31}

SECTIONS = [  # (id, (ru, kk), emoji)
    ("info", ("Сборник: информация и данные", "Жинақ: ақпарат және деректер"), "💾"),
    ("sec", ("Сборник: безопасность и программы", "Жинақ: қауіпсіздік және бағдарламалар"), "🛡️"),
    ("logic", ("Сборник: логика", "Жинақ: логика"), "🔀"),
    ("web", ("Сборник: веб и базы данных", "Жинақ: веб және деректер қорлары"), "🌐"),
    ("xl", ("Сборник: электронные таблицы", "Жинақ: электрондық кестелер"), "📊"),
    ("loop", ("Сборник: Python — ветвления и циклы", "Жинақ: Python — тармақталу және циклдер"), "🔁"),
    ("fun", ("Сборник: Python — функции", "Жинақ: Python — функциялар"), "🧩"),
    ("str", ("Сборник: Python — строки и файлы", "Жинақ: Python — жолдар және файлдар"), "🔤"),
    ("arr", ("Сборник: Python — массивы", "Жинақ: Python — массивтер"), "🗂️"),
]


def register(lesson, M):
    """Добавляет уроки в ubt.LESSONS и возвращает разделы для UBT_SECTIONS."""
    ru = json.loads((HERE / "ubt_book.json").read_text(encoding="utf-8"))
    kf = HERE / "ubt_book_kk.json"
    kk = json.loads(kf.read_text(encoding="utf-8")) if kf.exists() else {}
    emoji = {s[0]: s[2] for s in SECTIONS}
    ids = {s[0]: [] for s in SECTIONS}
    for b in ru:
        lid = f"ent_b{b['id']}"
        k = kk.get(str(b["id"]), {})
        title = (f"{b['title']}", k.get("title", b["title"]))
        ctx_ru, ctx_kk = b["ctx"], k.get("ctx", b["ctx"])
        hint_ru = "\n\nРазбери программу или таблицу ниже и ответь на вопросы." if b["code"] else ""
        hint_kk = "\n\nТөмендегі бағдарламаны немесе кестені талдап, сұрақтарға жауап бер." if b["code"] else ""
        theory = (f"{ctx_ru}{hint_ru}\n\n<i>{SOURCE_RU}</i>", f"{ctx_kk}{hint_kk}\n\n<i>{SOURCE_KK}</i>")
        code_ru = b["code"]
        code_kk = k.get("code", code_ru)
        code = (code_ru, code_kk) if code_ru else None
        quiz = []
        for i, q in enumerate(b["qs"]):
            kq = k["qs"][i] if k and i < len(k.get("qs", [])) else {}
            opts_ru = q["opts"]
            opts_kk = kq.get("opts", opts_ru)
            ex_ru = q["ex"] or EX_DEFAULT[0]
            ex_kk = kq.get("ex") or (EX_DEFAULT[1] if not q["ex"] else q["ex"])
            quiz.append(M((q["q"], kq.get("q", q["q"])), (opts_ru, opts_kk), q["ans"], (ex_ru, ex_kk), code,
                          (ctx_ru, ctx_kk) if b["id"] in CTX_IN_QUIZ else None))
        lesson(lid, emoji[b["sec"]], title, theory, TIP, quiz, code=code, py=bool(b["py"]))
        ids[b["sec"]].append(lid)
    return [(t, ids[sid]) for sid, t, _ in SECTIONS if ids[sid]]
