import { Background, Text, useOutputs } from "smoothium";

export default function LayerPanel() {
  const outputs = useOutputs();
  for (const output of outputs) {
    console.log(`[workarea] ${output.name} ${JSON.stringify(output.workArea)}`);
  }
  return <Background fill="#101014">
    <Text width={800} y={40} size={22} align="center" color="white">
      {outputs.map(output => `${output.name} ${JSON.stringify(output.workArea)}`).join(" · ")}
    </Text>
  </Background>;
}
