module.exports = function inlineAsset(source) {
  return "export default " + JSON.stringify("data:application/octet-stream;base64," + source.toString("base64"));
};
module.exports.raw = true;
