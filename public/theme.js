try {
  const saved = localStorage.getItem("shez-theme");
  if (saved === "dark" || saved === "light") document.documentElement.dataset.theme = saved;
} catch { /* Storage may be disabled. */ }
