(() => {
  const historyLink = document.querySelector(".workspace-head .admin-images-link");
  if (!historyLink || document.getElementById("gtmStandaloneEngineLink")) return;
  const links = document.createElement("div");
  links.className = "gtm-workspace-links";
  const engine = document.createElement("a");
  engine.id = "gtmStandaloneEngineLink";
  engine.className = "admin-images-link";
  engine.href = "/tools/visual-engine/";
  engine.target = "_blank";
  engine.rel = "noopener";
  engine.textContent = "哲文 3D 工作台";
  historyLink.before(links);
  links.append(engine, historyLink);
})();
