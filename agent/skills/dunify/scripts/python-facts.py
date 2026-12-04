import ast
import json
import sys
import warnings


def imports(tree):
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            yield from ({"module": alias.name, "names": [], "level": 0} for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            names = [alias.name for alias in node.names]
            yield {"module": node.module or "", "names": names, "level": node.level}


def facts(path):
    with open(path, "rb") as file:
        source = file.read()
    try:
        return {"imports": list(imports(ast.parse(source, path)))}
    except (SyntaxError, ValueError) as error:
        return {"error": str(error)}


warnings.simplefilter("ignore")
print(json.dumps({path: facts(path) for path in json.load(sys.stdin)}))
