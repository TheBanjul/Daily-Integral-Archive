let typesetQueue = Promise.resolve();

function renderMath(element, value, inline = false) {
  const mathJax = window.MathJax;
  const content = inline
    ? value.replace(/\\\[([\s\S]*?)\\\]/g, "\\($1\\)")
    : value;
  if (mathJax && typeof mathJax.typesetClear === "function") {
    mathJax.typesetClear([element]);
  }
  element.textContent = content;

  if (!mathJax || typeof mathJax.typesetPromise !== "function") {
    console.error("MathJax is unavailable; LaTeX content cannot be typeset.");
    return;
  }

  typesetQueue = typesetQueue
    .then(() => mathJax.typesetPromise([element]))
    .catch(error => {
      console.error("Could not typeset LaTeX content.", error);
    });
}

window.renderMath = renderMath;
