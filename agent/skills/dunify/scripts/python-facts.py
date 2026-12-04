import ast
import io
import json
import sys
import tokenize
import warnings

layout = {tokenize.COMMENT, tokenize.NL, tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.ENCODING, tokenize.ENDMARKER}


def imports(tree):
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            yield from ({"module": alias.name, "names": [], "level": 0} for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            names = [alias.name for alias in node.names]
            yield {"module": node.module or "", "names": names, "level": node.level}


def rows(first, last):
    return range(first, last + 1)


def prose_lines(source, tree):
    tokens = list(tokenize.tokenize(io.BytesIO(source).readline))
    code = {row for token in tokens if token.type not in layout for row in rows(token.start[0], token.end[0])}
    comments = {token.start[0] for token in tokens if token.type == tokenize.COMMENT} - code
    strings = {
        row
        for node in ast.walk(tree)
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant) and isinstance(node.value.value, str)
        for row in rows(node.lineno, node.end_lineno)
    }
    return len(comments | strings)


def facts(path):
    with open(path, "rb") as file:
        source = file.read()
    try:
        tree = ast.parse(source, path)
        return {"imports": list(imports(tree)), "proseLines": prose_lines(source, tree)}
    except (SyntaxError, ValueError, tokenize.TokenError) as error:
        return {"error": str(error)}


warnings.simplefilter("ignore")
print(json.dumps({path: facts(path) for path in json.load(sys.stdin)}))
