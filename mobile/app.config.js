// app.json, plus the API address: FOGAHEAD_API_URL=http://192.168.1.5:3000 npx expo start --clear
// Without --clear, Metro can reuse a cached bundle that has the old address.
// On a phone, "localhost" is the phone, so use the laptop's LAN address.
module.exports = ({ config }) => ({
  ...config,
  extra: { ...config.extra, apiUrl: process.env.FOGAHEAD_API_URL ?? config.extra.apiUrl },
});
