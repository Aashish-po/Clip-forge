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
    from app import auth, ctx, db, templates

    db.init()
    try:
        user = auth.local_user().id
        with ctx.as_user(user):
            payload = templates.all_templates()
            check("templates include built-in styles", len(payload["templates"]) >= 3)
            made = templates.add("My style", payload["templates"][0]["look"])
            check("a style can be created", made["name"] == "My style")
            edited = templates.edit(made["id"], "My look", made["look"])
            check("a style can be edited", edited["name"] == "My look")
            templates.set_default(edited["id"])
            check(
                "a style can become the default",
                templates.pick()["layout"] in payload["layouts"],
            )
            templates.drop(edited["id"])
            check("a style can be deleted", templates.get(edited["id"]) is None)
            clean = templates.clean_look({"cap": {"size": 9999}, "layout": "nonsense"})
            check(
                "unknown look values are cleaned",
                clean["cap"]["size"] == 200 and clean["layout"] == "blur",
            )
    finally:
        db.engine.dispose()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="cg-templates-") as data:
        main(data)
