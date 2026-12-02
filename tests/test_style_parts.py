import os
import sys
import tempfile

sys.path.insert(0, ".")


def check(name, condition):
    if not condition:
        raise AssertionError(name)
    print(f"PASS {name}")


def main(data):
    os.environ.update(CLIPGRID_DATA=data, DATABASE_URL="", CLIPGRID_ACCOUNTS="0")
    from app import auth, ctx, db, render, templates

    db.init()
    try:
        user = auth.local_user().id
        with ctx.as_user(user):
            look = templates.clean_look(
                {"cap": {"size": 120, "hi": "ABCDEF"}, "hook": {"size": 80}}
            )
            ass = render.build_ass(
                [{"w": "Hello", "s": 0.2, "e": 0.8}],
                0.0,
                3.0,
                "Hello",
                look["cap"],
                [],
                300,
                1400,
                look["hook"],
            )
            check("caption look reaches ASS", "fs120" in ass)
            check("caption highlight reaches ASS styles", "ABCDEF" in ass)
            check(
                "legacy geometry remains available",
                render.geometry(1920, 1080, "blur")[0] == "blur",
            )
    finally:
        db.engine.dispose()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="cg-style-") as data:
        main(data)
